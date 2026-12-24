import json
import tempfile
import unittest
from http.client import HTTPConnection
from http.server import HTTPServer
from io import BytesIO
from pathlib import Path
from threading import Thread
from unittest.mock import patch

from PIL import Image, ImageChops, ImageEnhance

from scripts import onboarder_helper


class OnboarderTypeTests(unittest.TestCase):
    def test_replacement_alignment_rejects_shift_and_unverifiable_image(self):
        image = Image.new("RGBA", (30, 30))
        for y in range(30):
            for x in range(30):
                image.putpixel((x, y), ((x * 37 + y * 17) % 256, (x * 13 + y * 23) % 256, x * 7 % 256, 255))
        onboarder_helper.verify_replacement_alignment(image, image.copy())
        adjusted = ImageEnhance.Brightness(image).enhance(1.2)
        onboarder_helper.verify_replacement_alignment(adjusted, image)
        with self.assertRaisesRegex(onboarder_helper.ProcessingError, "aligned"):
            onboarder_helper.verify_replacement_alignment(ImageChops.offset(image, 1, 0), image)
        with self.assertRaisesRegex(onboarder_helper.ProcessingError, "aligned"):
            onboarder_helper.verify_replacement_alignment(Image.new("RGBA", (30, 30), "white"), Image.new("RGBA", (30, 30), "white"))

    def test_recorded_crop_recreates_the_rotated_source(self):
        source = Image.new("RGBA", (12, 8))
        for y in range(2, 6):
            for x in range(3, 9):
                source.putpixel((x, y), (x * 20, y * 30, 50, 255))
        data = BytesIO()
        source.save(data, format="PNG")
        geometry = {}
        with patch.object(onboarder_helper, "SHEET_INCHES", (3, 5)):
            trimmed = onboarder_helper.crop_transparent_scan(data.getvalue(), 2, geometry)
        rotated = trimmed.rotate(-90, resample=Image.Resampling.BICUBIC, expand=True)
        expected, bounds = onboarder_helper.trim_transparent_image(rotated)
        geometry["rotatedCrop"] = list(bounds)
        result = onboarder_helper.crop_with_saved_geometry(data.getvalue(), geometry, 90)
        self.assertEqual(result.size, expected.size)
        self.assertIsNone(ImageChops.difference(result, expected).getbbox())
        with self.assertRaisesRegex(onboarder_helper.ProcessingError, "dimensions"):
            onboarder_helper.crop_with_saved_geometry(data.getvalue(), {**geometry, "inputSize": [11, 8]}, 90)

    def test_replacement_recovers_after_archive_commit_without_removing_new_thumbnails(self):
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            source_id, first_id, second_id = "a" * 32, "b" * 32, "c" * 32
            config = {"width": 30, "height": 30, "tileWidth": 30, "tileHeight": 30,
                      "tileOverlap": 0, "tilesUrl": "", "fileFormat": "webp", "minLevel": 0, "maxLevel": 1,
                      "tileUrls": {"1/0_0": "https://old.example/tile"}}
            source = {"id": source_id, "title": "Source", "widthInches": .075, "heightInches": .075}
            old_items = [
                {"id": item_id, "topic": topic, "brand": "Brand", "date": "", "description": "",
                 "tileConfig": config, "arenaChannelId": 123, "widthInches": .025, "heightInches": .025,
                 "imagePath": f"/scan-thumbnails/{item_id}/thumbnail-1024.webp",
                 "source": {**source, "region": {"x": x, "y": 2, "width": 10, "height": 10, "angle": 0}}}
                for item_id, topic, x in [(first_id, "First", 1), (second_id, "Second", 15)]
            ]
            items_path = root / "items.json"
            items_path.write_text(json.dumps(old_items))
            for item in old_items:
                thumbnail = root / "thumbs" / item["id"] / "thumbnail-1024.webp"
                thumbnail.parent.mkdir(parents=True)
                thumbnail.write_bytes(b"old")
            image = Image.new("RGBA", (30, 30))
            for y in range(30):
                for x in range(30):
                    image.putpixel((x, y), ((x * 37 + y * 17) % 256, (x * 13 + y * 23) % 256, x * 7 % 256, 255))

            def crop(_upload, _dpi, geometry):
                geometry.update({"inputSize": [30, 30], "sheet": [0, 0, 30, 30], "crop": [0, 0, 30, 30]})
                return image.copy()

            def publish(item, _job, _progress, _save):
                return {**item, "tileConfig": {**config, "tileUrls": {"1/0_0": "https://new.example/tile"}}}

            with (
                patch.object(onboarder_helper, "ITEMS_PATH", items_path),
                patch.object(onboarder_helper, "OUTPUT_DIR", root / "output"),
                patch.object(onboarder_helper, "THUMBNAILS_DIR", root / "thumbs"),
                patch.object(onboarder_helper, "TILE_SIZE", (30, 30)),
                patch.object(onboarder_helper, "crop_transparent_scan", side_effect=crop),
                patch.object(onboarder_helper, "crop_published_region", side_effect=lambda *_: image.copy()),
                patch.object(onboarder_helper.arena, "access_token", return_value="token"),
                patch.object(onboarder_helper.arena, "check_scan_channel"),
                patch.object(onboarder_helper.arena, "publish_item", side_effect=publish) as publisher,
            ):
                with patch.object(onboarder_helper, "finish_replacement", side_effect=OSError("interrupted")):
                    with self.assertRaises(OSError):
                        onboarder_helper.replace_scan_source(b"replacement", {"id": source_id, "rotation": 0})
                saved = onboarder_helper.replace_scan_source(b"replacement", {"id": source_id, "rotation": 0})
                self.assertEqual(publisher.call_count, 1)
                self.assertEqual([item["id"] for item in saved], [first_id, second_id])
                for before, after in zip(old_items, saved):
                    self.assertEqual(after["source"]["region"], before["source"]["region"])
                    self.assertEqual(after["widthInches"], before["widthInches"])
                    self.assertEqual(after["topic"], before["topic"])
                    self.assertTrue((root / "thumbs" / after["id"] / Path(after["imagePath"]).parent.name / "thumbnail-1024.webp").is_file())
                    self.assertFalse((root / "thumbs" / after["id"] / "thumbnail-1024.webp").exists())
                self.assertEqual(len(list((root / "output" / "replacement-cleanups").glob("*.json"))), 1)

    def test_old_tiles_are_disconnected_only_after_public_archive_changes(self):
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            source_id = "a" * 32
            old_url, new_url = "https://old.example/tile", "https://new.example/tile"
            items_path = root / "items.json"
            items_path.write_text(json.dumps([{"tileConfig": {"tileUrls": {"1/0_0": new_url}}}]))
            cleanup_dir = root / "output" / "replacement-cleanups"
            cleanup_dir.mkdir(parents=True)
            record = cleanup_dir / ("b" * 32 + ".json")
            record.write_text(json.dumps({"sourceId": source_id, "channelId": 123,
                                          "oldUrls": [old_url], "newUrls": [new_url]}))
            published = [{"tileConfig": {"tileUrls": {"1/0_0": old_url}}}]

            def open_public(*_args, **_kwargs):
                return BytesIO(json.dumps(published).encode())

            def request(method, path, _token):
                if method == "GET":
                    return {"data": [{"image": {"src": old_url}, "metadata": {"retrospreads_asset": "tiles/1/0_0.webp"},
                                      "connection": {"id": 456}}], "meta": {"has_more_pages": False}}
                self.assertEqual((method, path), ("DELETE", "connections/456"))
                return {}

            with (
                patch.object(onboarder_helper, "ITEMS_PATH", items_path),
                patch.object(onboarder_helper, "OUTPUT_DIR", root / "output"),
                patch.object(onboarder_helper, "build_opener") as opener,
                patch.object(onboarder_helper.arena, "access_token", return_value="token"),
                patch.object(onboarder_helper.arena, "check_scan_channel"),
                patch.object(onboarder_helper.arena, "request_json", side_effect=request) as api,
            ):
                opener.return_value.open.side_effect = open_public
                self.assertEqual(onboarder_helper.cleanup_replaced_tiles(), {"pending": 1, "cleaned": 0})
                api.assert_not_called()
                published[0]["tileConfig"]["tileUrls"]["1/0_0"] = new_url
                self.assertEqual(onboarder_helper.cleanup_replaced_tiles(), {"pending": 0, "cleaned": 1})
                self.assertFalse(record.exists())
                self.assertEqual(api.call_count, 2)

    def test_transparent_trim_ignores_faint_edges_and_isolated_pixels(self):
        image = Image.new("RGBA", (12, 10))
        for x in range(2, 10):
            for y in range(2, 8):
                image.putpixel((x, y), (30, 30, 30, 255))
        for x in range(12):
            image.putpixel((x, 1), (30, 30, 30, 80))
        image.putpixel((0, 9), (30, 30, 30, 255))

        trimmed, bounds = onboarder_helper.trim_transparent_image(image)

        self.assertEqual(bounds, (2, 2, 10, 8))
        self.assertEqual(trimmed.size, (8, 6))

    def test_region_trim_moves_and_resizes_rotated_area(self):
        image = Image.new("RGBA", (10, 8))
        for x in range(2, 8):
            for y in range(3, 6):
                image.putpixel((x, y), (30, 30, 30, 255))

        cropped, region = onboarder_helper.trim_region_image(
            image, {"x": 10, "y": 20, "width": 10, "height": 8, "angle": 90}
        )

        self.assertEqual(cropped.size, (6, 3))
        self.assertAlmostEqual(region["x"], 7)
        self.assertAlmostEqual(region["y"], 22)
        self.assertEqual(region["width"], 6)
        self.assertEqual(region["height"], 3)
        self.assertEqual(region["angle"], 90)
        opaque = Image.new("RGBA", (4, 3), "red")
        unchanged_image, unchanged_region = onboarder_helper.trim_region_image(
            opaque, {"x": 1.25, "y": 2.5, "width": 3.5, "height": 4.75, "angle": 0.2}
        )
        self.assertEqual(unchanged_image.size, opaque.size)
        self.assertEqual(unchanged_region, {"x": 1.25, "y": 2.5, "width": 3.5, "height": 4.75, "angle": 0.2})

    def test_source_rotation_is_applied_before_first_tile_creation(self):
        metadata = onboarder_helper.normalize_metadata({
            "sourceTitle": "Source", "rotation": 90,
            "spreads": [{"topic": "Ad", "brand": "Brand", "date": "1967", "type": "Ad"}],
        })
        with tempfile.TemporaryDirectory() as directory:
            with (
                patch.object(onboarder_helper, "OUTPUT_DIR", Path(directory)),
                patch.object(onboarder_helper, "PREVIEW_IMAGES", {}),
                patch.object(onboarder_helper, "crop_transparent_scan", return_value=Image.new("RGBA", (10, 6), "red")),
            ):
                preview = onboarder_helper.create_preview(b"", metadata)
                self.assertEqual((preview["cropWidth"], preview["cropHeight"]), (6, 10))
                tiled = onboarder_helper.create_preview_tiles(preview["previewId"])["item"]
                self.assertEqual((tiled["tileConfig"]["width"], tiled["tileConfig"]["height"]), (6, 10))

    def test_rotated_region_validation_and_upright_crop(self):
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            tiles = root / "tiles" / "1"
            tiles.mkdir(parents=True)
            image = Image.new("RGBA", (10, 10), (0, 0, 0, 255))
            for x in range(10):
                for y in range(10):
                    image.putpixel((x, y), (x * 20, y * 20, 0, 255))
            image.save(tiles / "0_0.webp", lossless=True)
            region = {"x": 8, "y": 2, "width": 4, "height": 3, "angle": 90}
            with patch.object(onboarder_helper, "TILE_SIZE", (10, 10)):
                onboarder_helper.validate_region(region, 10, 10)
                with onboarder_helper.crop_preview_region(root, region) as result:
                    self.assertEqual(result.size, (4, 3))
                    self.assertGreater(result.getpixel((0, 0))[1], 0)
                    self.assertGreater(result.getpixel((3, 0))[1], result.getpixel((0, 0))[1])
                    self.assertLess(result.getpixel((0, 2))[0], result.getpixel((0, 0))[0])
            with self.assertRaisesRegex(onboarder_helper.ProcessingError, "outside"):
                onboarder_helper.validate_region({**region, "x": 1}, 10, 10)
            with self.assertRaisesRegex(onboarder_helper.ProcessingError, "invalid"):
                onboarder_helper.validate_region({**region, "angle": float("nan")}, 10, 10)

    def test_area_edit_stages_thumbnails_before_committing_archive(self):
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            items_path = root / "items.json"
            item_id = "a" * 32
            item = {"id": item_id, "topic": "Ad", "brand": "Brand", "date": "1967",
                    "type": "Ad", "widthInches": 0.025, "heightInches": 0.025,
                    "tileConfig": {"width": 10, "height": 10}, "arenaChannelId": 123,
                    "imagePath": f"/scan-thumbnails/{item_id}/thumbnail-1024.webp"}
            items_path.write_text(json.dumps([item]))
            old_thumbnail = root / "thumbnails" / item_id / "thumbnail-1024.webp"
            old_thumbnail.parent.mkdir(parents=True)
            old_thumbnail.write_bytes(b"old thumbnail")
            region = {"x": 2, "y": 1, "width": 5, "height": 6, "angle": 0}
            with (
                patch.object(onboarder_helper, "ITEMS_PATH", items_path),
                patch.object(onboarder_helper, "THUMBNAILS_DIR", root / "thumbnails"),
                patch.object(onboarder_helper, "crop_published_region", side_effect=lambda *_: Image.new("RGBA", (5, 6), "red")),
            ):
                with patch.object(onboarder_helper, "write_json_atomically", side_effect=OSError("disk full")):
                    with self.assertRaises(OSError):
                        onboarder_helper.edit_items([{"id": item_id, "region": region}])
                self.assertEqual(json.loads(items_path.read_text()), [item])
                self.assertEqual(list((root / "thumbnails" / item_id).iterdir()), [old_thumbnail])
                saved = onboarder_helper.edit_items([{"id": item_id, "region": region}])[0]
                self.assertEqual(saved["source"]["region"], region)
                self.assertEqual(saved["source"]["year"], "1967")
                self.assertEqual(saved["date"], "1967")
                self.assertEqual(saved["widthInches"], 0.0125)
                self.assertTrue((root / "thumbnails" / item_id / Path(saved["imagePath"]).parent.name / "thumbnail-1024.webp").is_file())
                self.assertFalse(old_thumbnail.exists())

    def test_saved_spreads_are_tightened_and_standalone_content_gets_a_fit_region(self):
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            items_path = root / "items.json"
            spread_id, standalone_id = "a" * 32, "b" * 32
            source = {
                "id": "c" * 32, "title": "Source", "widthInches": 1, "heightInches": 1,
                "region": {"x": 0, "y": 0, "width": 10, "height": 10},
            }
            config = {"width": 10, "height": 10, "tileWidth": 10, "tileHeight": 10,
                      "tileOverlap": 0, "tilesUrl": "", "fileFormat": "webp",
                      "minLevel": 0, "maxLevel": 1}
            spread = {"id": spread_id, "topic": "Spread", "brand": "", "date": "",
                      "description": "", "type": "", "imagePath": "/old.webp",
                      "tileConfig": config, "source": source, "arenaChannelId": 1,
                      "widthInches": 1, "heightInches": 1}
            standalone = {"id": standalone_id, "topic": "Standalone", "brand": "",
                          "date": "", "description": "", "type": "", "imagePath": "/old.webp",
                          "tileConfig": config, "widthInches": 1, "heightInches": 1}
            items_path.write_text(json.dumps([spread, standalone]))
            image = Image.new("RGBA", (10, 10))
            for x in range(2, 9):
                for y in range(1, 8):
                    image.putpixel((x, y), (30, 30, 30, 255))
            with (
                patch.object(onboarder_helper, "ITEMS_PATH", items_path),
                patch.object(onboarder_helper, "THUMBNAILS_DIR", root / "thumbnails"),
                patch.object(onboarder_helper, "crop_published_region", return_value=image),
            ):
                changed = onboarder_helper.tighten_saved_spread_regions()
                saved = json.loads(items_path.read_text())

            self.assertEqual(changed, [spread_id, standalone_id])
            self.assertEqual(saved[0]["source"]["region"], {"x": 2, "y": 1, "width": 7, "height": 7})
            self.assertEqual(saved[1]["contentRegion"], {"x": 2, "y": 1, "width": 7, "height": 7})
            self.assertEqual((saved[0]["widthInches"], saved[0]["heightInches"]), (0.7, 0.7))

    def test_area_edit_fetches_only_validated_published_tiles(self):
        image_bytes = BytesIO()
        Image.new("RGBA", (4, 4), "red").save(image_bytes, format="WEBP", lossless=True)
        config = {
            "width": 4, "height": 4, "tileWidth": 4, "tileHeight": 4, "maxLevel": 1,
            "tileUrls": {"1/0_0": "https://d2w9rnfcy7mm78.cloudfront.net/tile.webp"},
        }
        response = BytesIO(image_bytes.getvalue())
        with (
            patch.object(onboarder_helper, "TILE_SIZE", (4, 4)),
            patch.object(onboarder_helper, "build_opener") as build_opener,
        ):
            build_opener.return_value.open.return_value = response
            with onboarder_helper.crop_published_region(config, {"x": 1, "y": 1, "width": 2, "height": 2}) as crop:
                self.assertEqual(crop.size, (2, 2))
            build_opener.return_value.open.assert_called_once()
            config["tileUrls"]["1/0_0"] = "https://localhost/tile.webp"
            with self.assertRaisesRegex(onboarder_helper.ProcessingError, "invalid source tile address"):
                onboarder_helper.crop_published_region(config, {"x": 1, "y": 1, "width": 2, "height": 2})
            build_opener.return_value.open.assert_called_once()

    def test_rotation_endpoint_returns_the_rotated_preview(self):
        with tempfile.TemporaryDirectory() as directory:
            metadata = onboarder_helper.normalize_metadata({
                "sourceTitle": "Source",
                "spreads": [{"topic": "Ad", "brand": "Brand", "date": "1967", "type": "Ad"}],
            })
            with (
                patch.object(onboarder_helper, "OUTPUT_DIR", Path(directory)),
                patch.object(onboarder_helper, "PREVIEW_IMAGES", {}),
                patch.object(onboarder_helper, "crop_transparent_scan", return_value=Image.new("RGBA", (10, 6), "red")),
                patch.object(onboarder_helper.OnboarderHandler, "log_message"),
            ):
                source_id = onboarder_helper.create_preview(b"", metadata)["previewId"]
                onboarder_helper.create_preview_tiles(source_id)
                server = HTTPServer(("127.0.0.1", 0), onboarder_helper.OnboarderHandler)
                thread = Thread(target=server.serve_forever)
                thread.start()
                try:
                    connection = HTTPConnection("127.0.0.1", server.server_port, timeout=5)
                    connection.request("POST", f"/api/previews/{source_id}/rotate",
                                       json.dumps({"degrees": 90}),
                                       {"Origin": "http://localhost:5173", "Content-Type": "application/json"})
                    response = connection.getresponse()
                    result = json.loads(response.read())
                    self.assertEqual(response.status, 200)
                    self.assertEqual((result["item"]["cropWidth"], result["item"]["cropHeight"]), (6, 10))
                    connection.close()
                finally:
                    server.shutdown()
                    server.server_close()
                    thread.join()

    def test_rotation_updates_saved_tiles_and_thumbnails_from_original(self):
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            items_path = root / "items.json"
            items_path.write_text("[]", encoding="utf-8")
            metadata = onboarder_helper.normalize_metadata({
                "sourceTitle": "Source",
                "sourceBrand": "Publisher", "sourceYear": "1950s", "sourceType": "Magazine",
                "spreads": [{"topic": "Ad", "brand": "Brand", "date": "1967", "type": "Ad"}],
            })
            image = Image.new("RGBA", (20, 12), (255, 0, 0, 255))
            for x in range(10, 20):
                for y in range(12):
                    image.putpixel((x, y), (0, 0, 255, 255))
            with (
                patch.object(onboarder_helper, "ITEMS_PATH", items_path),
                patch.object(onboarder_helper, "OUTPUT_DIR", root / "previews"),
                patch.object(onboarder_helper, "THUMBNAILS_DIR", root / "thumbnails"),
                patch.object(onboarder_helper, "TILE_SIZE", (8, 6)),
                patch.object(onboarder_helper, "crop_transparent_scan", return_value=image),
                patch.object(onboarder_helper.arena, "publish_item", side_effect=lambda item, *_: {**item, "arenaChannelId": 123}),
            ):
                source_id = onboarder_helper.create_preview(b"", metadata)["previewId"]
                onboarder_helper.create_preview_tiles(source_id)
                rotated = onboarder_helper.rotate_preview(source_id, 90)["item"]
                self.assertEqual((rotated["tileConfig"]["width"], rotated["tileConfig"]["height"]), (12, 20))
                onboarder_helper.rotate_preview(source_id, 180)
                angled = onboarder_helper.rotate_preview(source_id, 12.5)["item"]
                self.assertGreater(angled["cropWidth"], 20)
                self.assertGreater(angled["cropHeight"], 12)
                rotated = onboarder_helper.rotate_preview(source_id, 90)["item"]
                self.assertEqual((rotated["cropWidth"], rotated["cropHeight"]), (12, 20))
                region = {"x": 0, "y": 0, "width": 12, "height": 20}
                saved = onboarder_helper.save_source_preview(source_id, [region])[0]
                self.assertEqual(saved["date"], "1950s")
                self.assertEqual(
                    [saved["source"][field] for field in ("brand", "year", "type")],
                    ["Publisher", "1950s", "Magazine"],
                )
                self.assertEqual((saved["widthInches"], saved["heightInches"]), (12 / 400, 20 / 400))
                self.assertNotIn(source_id, onboarder_helper.PREVIEW_IMAGES)
                with Image.open(root / "thumbnails" / saved["id"] / "thumbnail-1024.webp") as thumbnail:
                    self.assertEqual(thumbnail.size, (12, 20))
                    top = thumbnail.getpixel((6, 2))
                    bottom = thumbnail.getpixel((6, 17))
                    self.assertGreater(top[0], top[2])
                    self.assertGreater(bottom[2], bottom[0])

    def test_failed_rotation_blocks_save_and_can_be_retried(self):
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            metadata = onboarder_helper.normalize_metadata({
                "sourceTitle": "Source",
                "spreads": [{"topic": "Ad", "brand": "Brand", "date": "1967", "type": "Ad"}],
            })
            with (
                patch.object(onboarder_helper, "OUTPUT_DIR", root / "previews"),
                patch.object(onboarder_helper, "ITEMS_PATH", root / "items.json"),
                patch.object(onboarder_helper, "crop_transparent_scan", return_value=Image.new("RGBA", (10, 6), "red")),
            ):
                (root / "items.json").write_text("[]", encoding="utf-8")
                source_id = onboarder_helper.create_preview(b"", metadata)["previewId"]
                onboarder_helper.create_preview_tiles(source_id)
                for value in (None, True, float("inf")):
                    with self.subTest(value=value), self.assertRaisesRegex(onboarder_helper.ProcessingError, "valid rotation"):
                        onboarder_helper.rotate_preview(source_id, value)
                with patch.object(onboarder_helper, "write_tile_levels", side_effect=OSError("disk error")):
                    with self.assertRaises(OSError):
                        onboarder_helper.rotate_preview(source_id, 90)
                with self.assertRaisesRegex(onboarder_helper.ProcessingError, "Process the source"):
                    onboarder_helper.save_source_preview(source_id, [{"x": 0, "y": 0, "width": 5, "height": 5}])
                rotated = onboarder_helper.rotate_preview(source_id, 90)["item"]
                self.assertEqual((rotated["cropWidth"], rotated["cropHeight"]), (6, 10))
                manifest_path = root / "previews" / source_id / "preview.json"
                manifest = json.loads(manifest_path.read_text())
                manifest["regions"] = [{"x": 0, "y": 0, "width": 5, "height": 5}]
                manifest_path.write_text(json.dumps(manifest))
                with self.assertRaisesRegex(onboarder_helper.ProcessingError, "cannot be rotated"):
                    onboarder_helper.rotate_preview(source_id, 180)
                onboarder_helper.PREVIEW_IMAGES.pop(source_id, None)

    def test_multiple_spreads_share_source_tiles_and_delete_only_the_last_channel(self):
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            items_path = root / "items.json"
            items_path.write_text("[]", encoding="utf-8")
            metadata = onboarder_helper.normalize_metadata({
                "sourceTitle": "Source",
                "spreads": [
                    {"topic": "Ad", "brand": "Brand", "date": "1967", "type": "Ad"},
                    {"topic": "Ad", "brand": "Brand", "date": "1968", "type": "Ad"},
                ],
            })
            image = Image.new("RGBA", (20, 12), (200, 30, 20, 255))
            regions = [{"x": 1, "y": 2, "width": 10, "height": 7},
                       {"x": 8, "y": 4, "width": 12, "height": 8}]
            def publish(item, *_):
                return {**item, "arenaChannelId": 123}
            with (
                patch.object(onboarder_helper, "ITEMS_PATH", items_path),
                patch.object(onboarder_helper, "OUTPUT_DIR", root / "previews"),
                patch.object(onboarder_helper, "THUMBNAILS_DIR", root / "thumbnails"),
                patch.object(onboarder_helper, "TILE_SIZE", (8, 6)),
                patch.object(onboarder_helper, "crop_transparent_scan", return_value=image),
                patch.object(onboarder_helper.arena, "publish_item", side_effect=publish) as published,
                patch.object(onboarder_helper.arena, "access_token", return_value="token"),
                patch.object(onboarder_helper.arena, "check_scan_channel") as check,
                patch.object(onboarder_helper.arena, "request_json") as request,
            ):
                preview = onboarder_helper.create_preview(b"", metadata)
                source_id = preview["previewId"]
                onboarder_helper.create_preview_tiles(source_id)
                with self.assertRaisesRegex(onboarder_helper.ProcessingError, "area"):
                    onboarder_helper.save_source_preview(source_id, [regions[0]])
                with self.assertRaisesRegex(onboarder_helper.ProcessingError, "outside"):
                    onboarder_helper.save_source_preview(source_id, [regions[0], {"x": 19, "y": 0, "width": 2, "height": 1}])
                saved = onboarder_helper.save_source_preview(source_id, regions)
                self.assertEqual(len(saved), 2)
                self.assertEqual([item["slug"] for item in saved], ["ad", "ad-2"])
                self.assertEqual([item["source"]["id"] for item in saved], [source_id, source_id])
                self.assertEqual([item["date"] for item in saved], ["", ""])
                self.assertTrue(all(not item["source"].get("year") for item in saved))
                self.assertEqual(saved[0]["widthInches"], 10 / 400)
                self.assertEqual(saved[1]["heightInches"], 8 / 400)
                self.assertEqual(published.call_count, 1)
                with Image.open(root / "thumbnails" / saved[0]["id"] / "thumbnail-1024.webp") as thumbnail:
                    self.assertEqual(thumbnail.size, (10, 7))
                self.assertEqual(onboarder_helper.save_source_preview(source_id, regions), saved)
                onboarder_helper.delete_item(saved[0]["id"])
                request.assert_not_called()
                self.assertEqual(len(json.loads(items_path.read_text())), 1)
                onboarder_helper.delete_item(saved[1]["id"])
                check.assert_called_once_with(source_id, 123, "token")
                request.assert_called_once_with("DELETE", "channels/123", "token")
                self.assertEqual(json.loads(items_path.read_text()), [])

    def test_shared_source_preserves_pending_publish_and_locked_regions(self):
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            items_path = root / "items.json"
            items_path.write_text("[]", encoding="utf-8")
            metadata = onboarder_helper.normalize_metadata({
                "sourceTitle": "Source",
                "spreads": [{"topic": "Ad", "brand": "Brand", "date": "1967", "type": "Ad"}],
            })
            def interrupted(_item, _directory, progress, save_progress):
                progress["pending"] = "channel"
                save_progress()
                raise onboarder_helper.arena.ArenaError("The request may have completed.")
            with (
                patch.object(onboarder_helper, "ITEMS_PATH", items_path),
                patch.object(onboarder_helper, "OUTPUT_DIR", root / "previews"),
                patch.object(onboarder_helper, "crop_transparent_scan", return_value=Image.new("RGBA", (10, 10), (200, 30, 20, 255))),
                patch.object(onboarder_helper.arena, "publish_item", side_effect=interrupted),
            ):
                source_id = onboarder_helper.create_preview(b"", metadata)["previewId"]
                onboarder_helper.create_preview_tiles(source_id)
                region = {"x": 0, "y": 0, "width": 5, "height": 5}
                with self.assertRaisesRegex(onboarder_helper.ProcessingError, "may have completed"):
                    onboarder_helper.save_source_preview(source_id, [region])
                with self.assertRaisesRegex(onboarder_helper.ProcessingError, "cannot be changed"):
                    onboarder_helper.save_source_preview(source_id, [{**region, "x": 1}])
                manifest = onboarder_helper.read_preview(root / "previews" / source_id)
                self.assertEqual(manifest["arena"]["pending"], "channel")
                self.assertEqual(json.loads(items_path.read_text()), [])

    def test_interrupted_shared_deletion_rechecks_whether_source_is_last(self):
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            source_id, item_id = "a" * 32, "b" * 32
            items_path = root / "items.json"
            items_path.write_text(json.dumps([{"id": item_id, "arenaChannelId": 123, "source": {"id": source_id}}]))
            previews = root / "previews"
            previews.mkdir()
            (previews / f"delete-{item_id}.json").write_text(json.dumps({"itemId": item_id, "shared": True}))
            with (
                patch.object(onboarder_helper, "ITEMS_PATH", items_path),
                patch.object(onboarder_helper, "OUTPUT_DIR", previews),
                patch.object(onboarder_helper, "THUMBNAILS_DIR", root / "thumbnails"),
                patch.object(onboarder_helper.arena, "access_token", return_value="token"),
                patch.object(onboarder_helper.arena, "check_scan_channel") as check,
                patch.object(onboarder_helper.arena, "request_json") as request,
            ):
                onboarder_helper.delete_item(item_id)
                check.assert_called_once_with(source_id, 123, "token")
                request.assert_called_once_with("DELETE", "channels/123", "token")
                self.assertEqual(json.loads(items_path.read_text()), [])

    def test_type_is_optional_and_must_be_single_text(self):
        self.assertEqual(onboarder_helper.normalize_metadata({"topic": "Scan", "brand": "Brand"})["type"], "")
        for value in (["Map"], "Map, Sticker"):
            with self.subTest(value=value), self.assertRaises(onboarder_helper.ProcessingError):
                onboarder_helper.normalize_metadata({"topic": "Scan", "brand": "Brand", "type": value})

    def test_brand_is_required_and_preserves_commas(self):
        self.assertEqual(
            onboarder_helper.normalize_metadata({"topic": "Scan", "brand": " Brand, Inc. "})["brand"],
            "Brand, Inc.",
        )
        for value in ("", " ", ["Brand"]):
            with self.subTest(value=value), self.assertRaises(onboarder_helper.ProcessingError):
                onboarder_helper.normalize_metadata({"topic": "Scan", "brand": value})

    def test_new_source_details_are_optional_and_validated(self):
        metadata = {
            "sourceTitle": "Source",
            "spreads": [{"topic": "Ad", "brand": "Brand", "date": "1967", "type": "Ad"}],
        }
        source = onboarder_helper.normalize_metadata(metadata)
        self.assertEqual([source[key] for key in ("sourceBrand", "sourceYear", "sourceType")], ["", "", ""])
        for field, value in (("sourceBrand", []), ("sourceYear", "19"), ("sourceYear", "1950ss"),
                             ("sourceYear", "1950S"), ("sourceType", "Ad, Map")):
            with self.subTest(field=field), self.assertRaises(onboarder_helper.ProcessingError):
                onboarder_helper.normalize_metadata({**metadata, field: value})
        with self.assertRaisesRegex(onboarder_helper.ProcessingError, "at least one spread"):
            onboarder_helper.normalize_metadata({**metadata, "spreads": []})

    def test_new_spreads_inherit_source_year_including_blank(self):
        metadata = {
            "sourceTitle": "Source",
            "spreads": [
                {"topic": "One", "brand": "Brand", "date": "1967", "type": "Ad"},
                {"topic": "Two", "brand": "Brand", "date": "", "type": "Map"},
            ],
        }
        for year in ("1972", "1980", "1950s", ""):
            with self.subTest(year=year):
                result = onboarder_helper.normalize_metadata({**metadata, "sourceYear": year})
                self.assertEqual([spread["date"] for spread in result["spreads"]], [year, year])
        spreads = [{**spread, "date": "1950s"} for spread in metadata["spreads"]]
        result = onboarder_helper.normalize_metadata({**metadata, "sourceYear": "1950s", "spreads": spreads})
        self.assertEqual([spread["date"] for spread in result["spreads"]], ["1950s", "1950s"])
        with self.assertRaisesRegex(onboarder_helper.ProcessingError, "four-digit year"):
            onboarder_helper.normalize_metadata({
                **metadata, "spreads": [{**metadata["spreads"][0], "date": "19"}],
            })

    def test_type_survives_preview_and_save(self):
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            items_path = root / "items.json"
            items_path.write_text("[]", encoding="utf-8")
            metadata = onboarder_helper.normalize_metadata(
                {"topic": "Scan", "brand": "Florida", "type": " Map "}
            )
            with (
                patch.object(onboarder_helper, "OUTPUT_DIR", root / "onboarded"),
                patch.object(onboarder_helper, "THUMBNAILS_DIR", root / "thumbnails"),
                patch.object(onboarder_helper, "ITEMS_PATH", items_path),
                patch.object(onboarder_helper.arena, "publish_item", side_effect=lambda item, *_: dict(item)),
                patch.object(
                    onboarder_helper,
                    "crop_transparent_scan",
                    return_value=Image.new("RGBA", (10, 10), (0, 0, 0, 255)),
                ),
            ):
                preview = onboarder_helper.create_preview(b"", metadata)
                preview_id = preview["previewId"]
                result = onboarder_helper.create_preview_tiles(preview_id)
                self.assertFalse((root / "onboarded" / preview_id / "source.png").exists())
                self.assertEqual(result["item"]["type"], "Map")
                self.assertEqual(result["item"]["thumbnailVariants"][0]["width"], 10)
                self.assertTrue(
                    (root / "onboarded" / preview_id / "thumbnail-1024.webp").is_file()
                )
                saved_item = onboarder_helper.save_preview(preview_id)
                self.assertEqual(onboarder_helper.save_preview(preview_id), saved_item)
                self.assertFalse((root / "onboarded" / preview_id).exists())

            saved = json.loads(items_path.read_text(encoding="utf-8"))
            self.assertEqual(saved[0]["type"], "Map")
            self.assertEqual(saved[0]["topic"], "Scan")
            self.assertEqual(saved[0]["brand"], "Florida")
            self.assertNotIn("title", saved[0])
            self.assertNotIn("tags", saved[0])
            self.assertEqual(saved[0]["thumbnailVariants"][0]["src"], f"/scan-thumbnails/{preview_id}/thumbnail-1024.webp")
            self.assertTrue((root / "thumbnails" / preview_id / "thumbnail-1024.webp").is_file())
            self.assertEqual(saved_item["slug"], "scan")
            self.assertEqual(saved[0]["slug"], "scan")

    def test_single_item_saves_the_whole_rotated_scan_without_a_source(self):
        metadata = onboarder_helper.normalize_metadata({
            "topic": "Decal", "brand": "Brand", "date": "1950s", "type": "Sticker", "rotation": 90,
        })
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            items_path = root / "items.json"
            items_path.write_text("[]", encoding="utf-8")
            with (
                patch.object(onboarder_helper, "ITEMS_PATH", items_path),
                patch.object(onboarder_helper, "OUTPUT_DIR", root / "previews"),
                patch.object(onboarder_helper, "THUMBNAILS_DIR", root / "thumbnails"),
                patch.object(onboarder_helper, "crop_transparent_scan", return_value=Image.new("RGBA", (12, 6), "red")),
                patch.object(onboarder_helper.arena, "publish_item", side_effect=lambda item, *_: dict(item)),
            ):
                preview = onboarder_helper.create_preview(b"", metadata)
                self.assertEqual((preview["cropWidth"], preview["cropHeight"]), (6, 12))
                item = onboarder_helper.create_preview_tiles(preview["previewId"])["item"]
                self.assertNotIn("rotation", item)
                saved = onboarder_helper.save_preview(preview["previewId"])
                self.assertNotIn("source", saved)
                self.assertEqual((saved["topic"], saved["brand"], saved["date"], saved["type"]),
                                 ("Decal", "Brand", "1950s", "Sticker"))
                self.assertEqual((saved["widthInches"], saved["heightInches"]), (6 / 400, 12 / 400))
                self.assertEqual(json.loads(items_path.read_text(encoding="utf-8")), [saved])

    def test_scan_slugs_handle_names_and_collisions(self):
        create_slug = onboarder_helper.create_item_slug
        self.assertEqual(create_slug("  Café & 日本  ", []), "café-日本")
        self.assertEqual(create_slug("!!!", []), "scan")
        self.assertEqual(create_slug("\u0301", []), "scan")
        existing = [
            {"id": "legacy", "slug": "ad"},
            {"id": "ad-2"},
            {"id": "other", "slug": "ad-3"},
        ]
        self.assertEqual(create_slug("Ad", existing), "ad-4")
        self.assertEqual(create_slug("Ad 2", existing), "ad-2-2")
        self.assertEqual(create_slug("Old", [{"id": "x", "previousSlugs": ["old"]}]), "old-2")

    def test_edit_preserves_old_links_and_unedited_scan_data(self):
        with tempfile.TemporaryDirectory() as directory:
            path = Path(directory) / "items.json"
            scan = {"id": "a", "title": "Old", "slug": "old", "previousSlugs": ["older"],
                    "date": "1970-02-01", "type": "Ad", "tags": ["One"], "imagePath": "/scan.webp"}
            path.write_text(json.dumps([scan, {"id": "b", "slug": "new"}]))
            with patch.object(onboarder_helper, "ITEMS_PATH", path):
                result = onboarder_helper.edit_items([{"id": "a", "topic": "New", "brand": "Two, Inc."}])
                self.assertEqual(result[0]["slug"], "new-2")
                self.assertEqual(result[0]["previousSlugs"], ["older", "old"])
                self.assertEqual(result[0]["date"], "1970-02-01")
                self.assertEqual(result[0]["imagePath"], "/scan.webp")
                self.assertEqual(result[0]["brand"], "Two, Inc.")
                self.assertNotIn("title", result[0])
                self.assertNotIn("tags", result[0])
                result = onboarder_helper.edit_items([{"id": "a", "topic": "Old"}])
                self.assertEqual(result[0]["slug"], "old")
                self.assertEqual(result[0]["previousSlugs"], ["older", "new-2"])

    def test_source_edit_updates_all_siblings_and_renames_channel_once(self):
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            path = root / "items.json"
            source_id = "a" * 32
            source = {"id": source_id, "title": "Original", "widthInches": 2, "heightInches": 3}
            items = [
                {"id": "one", "topic": "One", "brand": "Child", "arenaChannelId": 123, "source": {**source, "region": {"x": 0}}},
                {"id": "two", "topic": "Two", "brand": "Child", "arenaChannelId": 123, "source": {**source, "region": {"x": 1}}},
            ]
            path.write_text(json.dumps(items))
            channel = {"title": "Original", "metadata": {"retrospreads_id": source_id}}

            def request(method, _path, _token, value=None):
                if method == "PUT":
                    channel.update(value)
                return dict(channel)

            with (
                patch.object(onboarder_helper, "ITEMS_PATH", path),
                patch.object(onboarder_helper, "OUTPUT_DIR", root / "previews"),
                patch.object(onboarder_helper.arena, "access_token", return_value="token"),
                patch.object(onboarder_helper.arena, "request_json", side_effect=request) as api,
            ):
                edited = onboarder_helper.edit_items([
                    {"sourceId": source_id, "title": "New", "brand": "Source brand", "year": "1967", "type": "Magazine"},
                    {"id": "one", "brand": "New child"},
                ])
                self.assertEqual(len(edited), 2)
                self.assertEqual([item["source"]["title"] for item in edited], ["New", "New"])
                self.assertEqual([item["source"]["brand"] for item in edited], ["Source brand", "Source brand"])
                self.assertEqual([item["date"] for item in edited], ["1967", "1967"])
                self.assertEqual(edited[0]["brand"], "New child")
                self.assertEqual(edited[1]["brand"], "Child")
                self.assertEqual([item["source"]["region"]["x"] for item in edited], [0, 1])
                self.assertEqual(json.loads(path.read_text()), edited)
                self.assertEqual([call.args[0] for call in api.call_args_list], ["GET", "PUT"])
                self.assertFalse((root / "previews" / "source-edit.json").exists())

    def test_source_year_updates_children_and_rejects_individual_overrides(self):
        with tempfile.TemporaryDirectory() as directory:
            path = Path(directory) / "items.json"
            source_id = "a" * 32
            source = {"id": source_id, "title": "Source", "year": "1967"}
            items = [
                {"id": "one", "date": "1967-02-01", "source": dict(source)},
                {"id": "two", "date": "1967", "source": dict(source)},
                {"id": "standalone", "date": "1970-01-01"},
            ]
            path.write_text(json.dumps(items))
            with patch.object(onboarder_helper, "ITEMS_PATH", path):
                same = onboarder_helper.edit_items([{"sourceId": source_id, "year": "1967"}])
                self.assertEqual([item["date"] for item in same], ["1967-02-01", "1967"])
                changed = onboarder_helper.edit_items([{"sourceId": source_id, "year": "1968"}])
                self.assertEqual([item["date"] for item in changed], ["1968", "1968"])
                with self.assertRaisesRegex(onboarder_helper.ProcessingError, "source year"):
                    onboarder_helper.edit_items([{"sourceId": source_id, "year": "1969"}, {"id": "one", "year": "1970"}])
                self.assertEqual([item["date"] for item in json.loads(path.read_text())], ["1968", "1968", "1970-01-01"])
                decades = onboarder_helper.edit_items([{"sourceId": source_id, "year": "1950s"}])
                self.assertEqual([item["date"] for item in decades], ["1950s", "1950s"])
                self.assertEqual([item["source"]["year"] for item in decades], ["1950s", "1950s"])
                standalone = onboarder_helper.edit_items([{"id": "standalone", "year": "1950s"}])
                self.assertEqual(standalone[0]["date"], "1950s")
                cleared = onboarder_helper.edit_items([{"sourceId": source_id, "year": ""}])
                self.assertEqual([item["date"] for item in cleared], ["", ""])
                self.assertEqual(json.loads(path.read_text())[2]["date"], "1950s")

    def test_interrupted_source_rename_is_recovered_before_retry(self):
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            path = root / "items.json"
            source_id = "a" * 32
            original = [{"id": "one", "arenaChannelId": 123, "source": {"id": source_id, "title": "Old"}}]
            path.write_text(json.dumps(original))
            channel = {"title": "Old", "metadata": {"retrospreads_id": source_id}}
            interrupted = True

            def request(method, _path, _token, value=None):
                nonlocal interrupted
                if method == "PUT":
                    channel.update(value)
                    if interrupted:
                        interrupted = False
                        raise onboarder_helper.arena.ArenaError("Connection lost")
                return dict(channel)

            with (
                patch.object(onboarder_helper, "ITEMS_PATH", path),
                patch.object(onboarder_helper, "OUTPUT_DIR", root / "previews"),
                patch.object(onboarder_helper.arena, "access_token", return_value="token"),
                patch.object(onboarder_helper.arena, "request_json", side_effect=request) as api,
            ):
                change = [{"sourceId": source_id, "title": "New"}]
                with self.assertRaisesRegex(onboarder_helper.ProcessingError, "Retry"):
                    onboarder_helper.edit_items(change)
                self.assertEqual(json.loads(path.read_text()), original)
                self.assertTrue((root / "previews" / "source-edit.json").exists())
                saved = onboarder_helper.edit_items(change)
                self.assertEqual(saved[0]["source"]["title"], "New")
                self.assertEqual(json.loads(path.read_text()), saved)
                self.assertEqual([call.args[0] for call in api.call_args_list], ["GET", "PUT", "GET"])
                self.assertFalse((root / "previews" / "source-edit.json").exists())

    def test_source_details_and_spread_area_save_together(self):
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            path = root / "items.json"
            source_id, first_id, second_id = "a" * 32, "b" * 32, "c" * 32
            source = {"id": source_id, "title": "Source", "widthInches": 1, "heightInches": 1,
                      "region": {"x": 0, "y": 0, "width": 10, "height": 10}}
            items = [
                {"id": first_id, "source": source, "tileConfig": {"width": 10, "height": 10}},
                {"id": second_id, "source": dict(source)},
            ]
            path.write_text(json.dumps(items))
            region = {"x": 0, "y": 0, "width": 5, "height": 6}
            with (
                patch.object(onboarder_helper, "ITEMS_PATH", path),
                patch.object(onboarder_helper, "OUTPUT_DIR", root / "previews"),
                patch.object(onboarder_helper, "THUMBNAILS_DIR", root / "thumbnails"),
                patch.object(onboarder_helper, "crop_published_region", side_effect=lambda *_: Image.new("RGBA", (5, 6), "red")),
                patch.object(onboarder_helper.arena, "request_json") as api,
            ):
                saved = onboarder_helper.edit_items([
                    {"sourceId": source_id, "brand": "Publisher"},
                    {"id": first_id, "region": region},
                ])
                self.assertEqual([item["source"]["brand"] for item in saved], ["Publisher", "Publisher"])
                self.assertEqual(saved[0]["source"]["region"], region)
                self.assertEqual(saved[1]["source"]["region"], source["region"])
                self.assertEqual(saved[0]["widthInches"], 0.5)
                api.assert_not_called()

    def test_invalid_source_details_do_not_change_archive_or_arena(self):
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            path = root / "items.json"
            source_id = "a" * 32
            original = [{"id": "one", "arenaChannelId": 123, "source": {"id": source_id, "title": "Old"}}]
            path.write_text(json.dumps(original))
            with (
                patch.object(onboarder_helper, "ITEMS_PATH", path),
                patch.object(onboarder_helper, "OUTPUT_DIR", root / "previews"),
                patch.object(onboarder_helper.arena, "request_json") as api,
            ):
                for change in ({"title": ""}, {"year": "19"}, {"type": "One, Two"}):
                    with self.subTest(change=change), self.assertRaises(onboarder_helper.ProcessingError):
                        onboarder_helper.edit_items([{"sourceId": source_id, **change}])
                self.assertEqual(json.loads(path.read_text()), original)
                self.assertFalse((root / "previews" / "source-edit.json").exists())
                api.assert_not_called()

    def test_pending_source_edit_does_not_overwrite_other_archive_changes(self):
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            path = root / "items.json"
            source_id = "a" * 32
            original = [{"id": "one", "arenaChannelId": 123, "source": {"id": source_id, "title": "Old"}}]
            path.write_text(json.dumps(original))
            channel = {"title": "Old", "metadata": {"retrospreads_id": source_id}}

            def request(method, _path, _token, value=None):
                if method == "PUT":
                    raise onboarder_helper.arena.ArenaError("Connection lost")
                return channel

            with (
                patch.object(onboarder_helper, "ITEMS_PATH", path),
                patch.object(onboarder_helper, "OUTPUT_DIR", root / "previews"),
                patch.object(onboarder_helper.arena, "access_token", return_value="token"),
                patch.object(onboarder_helper.arena, "request_json", side_effect=request) as api,
            ):
                with self.assertRaises(onboarder_helper.ProcessingError):
                    onboarder_helper.edit_items([{"sourceId": source_id, "title": "New"}])
                other_changes = original + [{"id": "other"}]
                path.write_text(json.dumps(other_changes))
                with self.assertRaisesRegex(onboarder_helper.ProcessingError, "archive changed"):
                    onboarder_helper.read_items()
                self.assertEqual(json.loads(path.read_text()), other_changes)
                self.assertEqual(api.call_count, 2)

    def test_invalid_batch_edit_does_not_save_any_changes(self):
        with tempfile.TemporaryDirectory() as directory:
            path = Path(directory) / "items.json"
            original = [{"id": "a", "title": "Old", "slug": "old"},
                        {"id": "b", "title": "Other", "slug": "other"}]
            path.write_text(json.dumps(original))
            with patch.object(onboarder_helper, "ITEMS_PATH", path):
                with self.assertRaisesRegex(onboarder_helper.ProcessingError, "four-digit year"):
                    onboarder_helper.edit_items([{"id": "a", "topic": "New"}, {"id": "b", "year": "12"}])
            self.assertEqual(json.loads(path.read_text()), original)

    def test_legacy_tags_never_silently_discard_multiple_values(self):
        with tempfile.TemporaryDirectory() as directory:
            path = Path(directory) / "items.json"
            original = [{"id": "a", "title": "Old", "tags": ["One", "Two"]}]
            path.write_text(json.dumps(original))
            with patch.object(onboarder_helper, "ITEMS_PATH", path):
                with self.assertRaisesRegex(onboarder_helper.ProcessingError, "multiple old tags"):
                    onboarder_helper.edit_items([{"id": "a", "topic": "New"}])
            self.assertEqual(json.loads(path.read_text()), original)

    def test_save_preserves_items_added_during_upload(self):
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            items_path = root / "items.json"
            items_path.write_text("[]", encoding="utf-8")
            preview_id = "a" * 32
            preview = root / "previews" / preview_id
            preview.mkdir(parents=True)
            (preview / "thumbnail-1024.webp").write_bytes(b"image")
            (preview / "preview.json").write_text(json.dumps({
                "status": "ready", "item": {
                    "id": preview_id, "topic": "Scan",
                    "thumbnailVariants": [{"src": "/thumbnail-1024.webp", "width": 10}],
                },
            }), encoding="utf-8")

            def publish(item, *_):
                items_path.write_text(json.dumps([{"id": "other", "slug": "other"}]), encoding="utf-8")
                return dict(item)

            with (
                patch.object(onboarder_helper, "ITEMS_PATH", items_path),
                patch.object(onboarder_helper, "OUTPUT_DIR", root / "previews"),
                patch.object(onboarder_helper, "THUMBNAILS_DIR", root / "thumbnails"),
                patch.object(onboarder_helper.arena, "publish_item", side_effect=publish),
            ):
                onboarder_helper.save_preview(preview_id)
            self.assertEqual([item["id"] for item in json.loads(items_path.read_text())], ["other", preview_id])

    def test_deletion_recovers_after_uncertain_arena_response(self):
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            item_id = "a" * 32
            items_path = root / "items.json"
            items_path.write_text(json.dumps([{"id": item_id, "arenaChannelId": 123}]))
            previews = root / "previews"
            thumbnails = root / "thumbnails"
            (previews / item_id).mkdir(parents=True)
            (thumbnails / item_id).mkdir(parents=True)
            (thumbnails / item_id / "thumbnail-1024.webp").write_bytes(b"image")
            with (
                patch.object(onboarder_helper, "ITEMS_PATH", items_path),
                patch.object(onboarder_helper, "OUTPUT_DIR", previews),
                patch.object(onboarder_helper, "THUMBNAILS_DIR", thumbnails),
                patch.object(onboarder_helper.arena, "access_token", return_value="token"),
                patch.object(onboarder_helper.arena, "check_scan_channel", side_effect=[None, onboarder_helper.arena.ArenaError("Not found", 404)]),
                patch.object(onboarder_helper.arena, "request_json", side_effect=onboarder_helper.arena.ArenaError("Connection lost")) as request,
            ):
                with self.assertRaisesRegex(onboarder_helper.ProcessingError, "may be incomplete"):
                    onboarder_helper.delete_item(item_id)
                self.assertEqual(len(json.loads(items_path.read_text())), 1)
                self.assertTrue((thumbnails / item_id).exists())
                onboarder_helper.delete_item(item_id)
                request.assert_called_once_with("DELETE", "channels/123", "token")
            self.assertEqual(json.loads(items_path.read_text()), [])
            self.assertFalse((thumbnails / item_id).exists())
            self.assertFalse((previews / item_id).exists())


class ScanDpiTests(unittest.TestCase):
    def test_gallery_thumbnails_keep_aspect_ratio_and_avoid_upscaling(self):
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            image = Image.new("RGBA", (1000, 2000), (0, 0, 0, 255))
            variants = onboarder_helper.write_explorer_thumbnails(image, root, "/scan")
            self.assertEqual([variant["width"] for variant in variants], [512, 1000])
            with Image.open(root / "thumbnail-1024.webp") as small:
                self.assertEqual(small.size, (512, 1024))
            with Image.open(root / "thumbnail-3072.webp") as large:
                self.assertEqual(large.size, (1000, 2000))
            small_variants = onboarder_helper.write_explorer_thumbnails(
                Image.new("RGBA", (40, 20)), root, "/small"
            )
            self.assertEqual(len(small_variants), 1)

    def test_400_dpi_controls_size_and_tile_dimensions(self):
        with tempfile.TemporaryDirectory() as directory:
            metadata = onboarder_helper.normalize_metadata({"topic": "Scan", "brand": "Brand"})
            with (
                patch.object(onboarder_helper, "OUTPUT_DIR", Path(directory)),
                patch.object(
                    onboarder_helper,
                    "crop_transparent_scan",
                    return_value=Image.new("RGBA", (400, 200), (0, 0, 0, 255)),
                ) as crop,
            ):
                preview = onboarder_helper.create_preview(b"scan", metadata)
                item = onboarder_helper.create_preview_tiles(preview["previewId"])["item"]

            crop.assert_called_once_with(b"scan", 400, {})
            self.assertEqual((item["widthInches"], item["heightInches"]), (1, 0.5))
            self.assertEqual((item["tileConfig"]["width"], item["tileConfig"]["height"]), (400, 200))
            self.assertNotIn("sourceDpi", item)

    def test_crop_and_tiles_preserve_precise_dimensions(self):
        with tempfile.TemporaryDirectory() as directory:
            metadata = onboarder_helper.normalize_metadata({"topic": "Scan", "brand": "Brand"})
            with (
                patch.object(onboarder_helper, "OUTPUT_DIR", Path(directory)),
                patch.object(
                    onboarder_helper,
                    "crop_transparent_scan",
                    return_value=Image.new("RGBA", (409, 211), (0, 0, 0, 255)),
                ),
            ):
                preview = onboarder_helper.create_preview(b"scan", metadata)
                item = onboarder_helper.create_preview_tiles(preview["previewId"])["item"]

            self.assertEqual((preview["widthInches"], preview["heightInches"]), (1.0225, 0.5275))
            self.assertEqual((item["widthInches"], item["heightInches"]), (1.0225, 0.5275))

    def test_center_trimming_and_smaller_sheet_rejection(self):
        def png(width, height):
            image = Image.new("RGBA", (width, height))
            for y in range(height):
                for x in range(width):
                    image.putpixel((x, y), (x, y, 0, 255))
            output = BytesIO()
            image.save(output, format="PNG")
            return output.getvalue()

        with patch.object(onboarder_helper, "SHEET_INCHES", (3, 5)):
            cropped = onboarder_helper.crop_transparent_scan(png(12, 8), 2)
            self.assertEqual(cropped.size, (10, 6))
            self.assertEqual(cropped.getpixel((0, 0)), (1, 1, 0, 255))
            self.assertEqual(cropped.getpixel((9, 5)), (10, 6, 0, 255))
            self.assertEqual(onboarder_helper.crop_transparent_scan(png(8, 12), 2).size, (6, 10))
            with self.assertRaises(onboarder_helper.ProcessingError):
                onboarder_helper.crop_transparent_scan(png(10, 5), 2)

    def test_invalid_source_dpi_is_rejected(self):
        for dpi in (0, 300, 500, 600, "400", True):
            with self.subTest(dpi=dpi), self.assertRaises(onboarder_helper.ProcessingError):
                onboarder_helper.normalize_metadata({"topic": "Scan", "brand": "Brand", "sourceDpi": dpi})

    def test_tiles_match_deep_zoom_levels_for_odd_image_dimensions(self):
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            image = Image.new("RGBA", (5101, 3), (0, 0, 0, 255))
            counts = onboarder_helper.write_tile_levels(image, root, 400)
            self.assertEqual(counts, {200: 2, 400: 3})
            with Image.open(root / "0" / "1_0.webp") as edge:
                self.assertEqual(edge.size, (1, 2))
            with Image.open(root / "1" / "2_0.webp") as edge:
                self.assertEqual(edge.size, (1, 3))


class ArenaPublishingTests(unittest.TestCase):
    def test_find_legacy_channel_uses_matching_metadata_across_pages(self):
        pages = [
            {"data": [{"type": "Image", "id": 9, "metadata": {"retrospreads_id": "scan"}}],
             "meta": {"has_more_pages": True}},
            {"data": [{"type": "Channel", "id": 123, "metadata": {"retrospreads_id": "scan"}}],
             "meta": {"has_more_pages": False}},
        ]
        with patch.object(onboarder_helper.arena, "request_json", side_effect=pages):
            self.assertEqual(onboarder_helper.arena.find_scan_channel("scan", "token"), 123)

    def test_publishes_all_images_and_retains_progress(self):
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            for name in ("tiles/0/0_0.webp", "tiles/1/0_0.webp", "thumbnail-1024.webp"):
                path = root / name
                path.parent.mkdir(parents=True, exist_ok=True)
                path.write_bytes(b"image")
            item = {
                "id": "test-id",
                "slug": "ad",
                "topic": "Ad",
                "description": "x" * 2500,
                "thumbnailVariants": [{"src": "/preview/thumbnail-1024.webp", "width": 10}],
                "tileConfig": {
                    "width": 10, "height": 10, "tileWidth": 2550, "tileHeight": 1650,
                    "tilesUrl": "/preview/tiles/", "minLevel": 0, "maxLevel": 1,
                },
                "archiveSourcePath": "/preview/source.png",
            }
            calls = []

            def request(method, path, token, value=None):
                calls.append((method, path, value))
                if path == "channels":
                    return {"id": 123}
                if path == "blocks":
                    return {"id": len(calls)}
                return {}

            progress = {}
            with (
                patch.object(onboarder_helper.arena, "access_token", return_value="token"),
                patch.object(onboarder_helper.arena, "request_json", side_effect=request),
                patch.object(onboarder_helper.arena, "upload_file", return_value="https://example.test/upload"),
                patch.object(onboarder_helper.arena, "wait_for_image", side_effect=lambda token, block_id, path: f"https://example.test/{block_id}/{path.name}"),
            ):
                saved = onboarder_helper.arena.publish_item(item, root, progress, lambda: None)
                repeat = onboarder_helper.arena.publish_item(item, root, progress, lambda: None)

            self.assertEqual(saved, repeat)
            channel_calls = [call for call in calls if call[1] == "channels"]
            self.assertEqual(len(channel_calls), 1)
            self.assertEqual(channel_calls[0][2]["visibility"], "closed")
            self.assertEqual(channel_calls[0][2]["title"], "Ad")
            self.assertEqual(len([call for call in calls if call[1] == "blocks"]), 2)
            self.assertEqual(
                {call[2]["title"] for call in calls if call[1] == "blocks"},
                {"tiles/0/0_0.webp", "tiles/1/0_0.webp"},
            )
            self.assertEqual(len([call for call in calls if call[1] == "connections"]), 1)
            self.assertEqual(saved["thumbnailVariants"], item["thumbnailVariants"])
            self.assertEqual(saved["arenaChannelId"], 123)
            self.assertEqual(set(saved["tileConfig"]["tileUrls"]), {"0/0_0", "1/0_0"})
            self.assertNotIn("archiveSourcePath", saved)
            self.assertTrue(progress["connected"])
            self.assertFalse(any(call[0] == "PUT" for call in calls))

    def test_incomplete_tiles_and_ambiguous_request_are_not_retried(self):
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            item = {
                "id": "test-id", "topic": "Ad",
                "thumbnailVariants": [{"src": "/thumbnail.webp", "width": 10}],
                "tileConfig": {
                    "width": 10, "height": 10, "tileWidth": 2550, "tileHeight": 1650,
                    "minLevel": 0, "maxLevel": 1,
                },
            }
            with patch.object(onboarder_helper.arena, "request_json") as request:
                with self.assertRaisesRegex(onboarder_helper.arena.ArenaError, "incomplete"):
                    onboarder_helper.arena.publish_item(item, root, {}, lambda: None)
                with self.assertRaisesRegex(onboarder_helper.arena.ArenaError, "Check and remove"):
                    onboarder_helper.arena.publish_item(item, root, {"pending": "channel"}, lambda: None)
                request.assert_not_called()

    def test_interrupted_block_creation_requires_manual_check(self):
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            for name in ("tiles/0/0_0.webp", "tiles/1/0_0.webp", "thumbnail.webp"):
                path = root / name
                path.parent.mkdir(parents=True, exist_ok=True)
                path.write_bytes(b"image")
            item = {
                "id": "test-id", "topic": "Ad",
                "thumbnailVariants": [{"src": "/thumbnail.webp", "width": 10}],
                "tileConfig": {
                    "width": 10, "height": 10, "tileWidth": 2550, "tileHeight": 1650,
                    "minLevel": 0, "maxLevel": 1,
                },
            }
            progress = {}
            with (
                patch.object(onboarder_helper.arena, "access_token", return_value="token"),
                patch.object(onboarder_helper.arena, "upload_file", return_value="https://example.test/upload"),
                patch.object(onboarder_helper.arena, "request_json", side_effect=[{"id": 123}, onboarder_helper.arena.ArenaError("Connection lost")]) as request,
            ):
                with self.assertRaisesRegex(onboarder_helper.arena.ArenaError, "Check your local archive"):
                    onboarder_helper.arena.publish_item(item, root, progress, lambda: None)
                self.assertEqual(progress["pending"], "tiles/0/0_0.webp")
                with self.assertRaisesRegex(onboarder_helper.arena.ArenaError, "Check and remove"):
                    onboarder_helper.arena.publish_item(item, root, progress, lambda: None)
                self.assertEqual(request.call_count, 2)


class MapOnboarderTests(unittest.TestCase):
    @staticmethod
    def png(width, height, color):
        image = Image.new("RGBA", (width, height), color)
        data = BytesIO()
        image.save(data, format="PNG")
        image.close()
        return data.getvalue()

    def test_map_metadata_requires_a_bounded_grid_and_matching_files(self):
        metadata = {
            "topic": "Map",
            "brand": "Archive",
            "date": "",
            "type": "Map",
            "orientation": "horizontal",
            "columns": 2,
            "rows": 1,
        }
        with patch.object(onboarder_helper, "SOURCE_DPI", 2):
            normalized = onboarder_helper.normalize_map_metadata(metadata)
            self.assertEqual((normalized["columns"], normalized["rows"]), (2, 1))
            with self.assertRaisesRegex(onboarder_helper.ProcessingError, "up to"):
                onboarder_helper.normalize_map_metadata({**metadata, "columns": 7, "rows": 2})
            with self.assertRaisesRegex(onboarder_helper.ProcessingError, "valid map scan grid"):
                onboarder_helper.normalize_map_metadata({**metadata, "columns": True})

    def test_map_preview_stitches_ordered_scans_into_bounded_tiles(self):
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            left = self.png(4, 2, (240, 20, 20, 255))
            right = self.png(4, 2, (20, 40, 240, 255))
            metadata = {
                "topic": "Map",
                "brand": "Archive",
                "date": "",
                "type": "Map",
                "orientation": "horizontal",
                "columns": 2,
                "rows": 1,
                "sourceDpi": 2,
            }
            with (
                patch.object(onboarder_helper, "SOURCE_DPI", 2),
                patch.object(onboarder_helper, "SHEET_INCHES", (1, 2)),
                patch.object(onboarder_helper, "TILE_DPI_LEVELS", (1, 2)),
                patch.object(onboarder_helper, "TILE_SIZE", (2, 2)),
                patch.object(onboarder_helper, "THUMBNAIL_MAX_SIDES", (4, 8)),
                patch.object(onboarder_helper, "OUTPUT_DIR", root / "onboarded"),
            ):
                normalized = onboarder_helper.normalize_map_metadata(metadata)
                preview = onboarder_helper.create_map_preview([left, right], normalized)
                tiled = onboarder_helper.create_preview_tiles(preview["previewId"])["item"]

                self.assertEqual((preview["widthInches"], preview["heightInches"]), (4, 1))
                self.assertEqual((tiled["tileConfig"]["width"], tiled["tileConfig"]["height"]), (8, 2))
                self.assertEqual(tiled["type"], "Map")
                self.assertNotIn(preview["previewId"], onboarder_helper.PREVIEW_IMAGES)
                tile_dir = root / "onboarded" / preview["previewId"] / "tiles" / "1"
                with Image.open(tile_dir / "0_0.webp") as first_tile:
                    first_pixel = first_tile.convert("RGB").getpixel((0, 0))
                with Image.open(tile_dir / "2_0.webp") as third_tile:
                    third_pixel = third_tile.convert("RGB").getpixel((0, 0))
                self.assertGreater(first_pixel[0], first_pixel[2])
                self.assertGreater(third_pixel[2], third_pixel[0])

    def test_vertical_two_by_three_map_preserves_row_major_dimensions(self):
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            colors = (
                (240, 20, 20, 255),
                (20, 240, 20, 255),
                (20, 20, 240, 255),
                (240, 240, 20, 255),
                (240, 20, 240, 255),
                (20, 240, 240, 255),
            )
            uploads = [self.png(2, 4, color) for color in colors]
            metadata = {
                "topic": "Map",
                "brand": "Archive",
                "date": "",
                "type": "Map",
                "orientation": "vertical",
                "columns": 2,
                "rows": 3,
                "sourceDpi": 2,
            }
            with (
                patch.object(onboarder_helper, "SOURCE_DPI", 2),
                patch.object(onboarder_helper, "SHEET_INCHES", (1, 2)),
                patch.object(onboarder_helper, "TILE_DPI_LEVELS", (1, 2)),
                patch.object(onboarder_helper, "TILE_SIZE", (2, 4)),
                patch.object(onboarder_helper, "THUMBNAIL_MAX_SIDES", (4, 8)),
                patch.object(onboarder_helper, "OUTPUT_DIR", root / "onboarded"),
            ):
                normalized = onboarder_helper.normalize_map_metadata(metadata)
                preview = onboarder_helper.create_map_preview(uploads, normalized)
                item = onboarder_helper.create_preview_tiles(preview["previewId"])["item"]

                self.assertEqual((preview["widthInches"], preview["heightInches"]), (2, 6))
                self.assertEqual((item["tileConfig"]["width"], item["tileConfig"]["height"]), (4, 12))
                tile_dir = root / "onboarded" / preview["previewId"] / "tiles" / "1"
                for (tile_x, tile_y), color in zip(
                    ((0, 0), (1, 0), (0, 1), (1, 1), (0, 2), (1, 2)), colors
                ):
                    with Image.open(tile_dir / f"{tile_x}_{tile_y}.webp") as tile:
                        pixel = tile.convert("RGB").getpixel((0, 0))
                    self.assertGreater(pixel[0] + pixel[1] + pixel[2], 0)
                    self.assertGreater(pixel[color.index(max(color[:3]))], 200)

    def test_map_preview_rejects_scan_count_mismatch_and_wrong_dimensions(self):
        metadata = {
            "topic": "Map",
            "brand": "Archive",
            "date": "",
            "type": "Map",
            "orientation": "vertical",
            "columns": 2,
            "rows": 1,
        }
        with (
            patch.object(onboarder_helper, "SOURCE_DPI", 2),
            patch.object(onboarder_helper, "SHEET_INCHES", (1, 2)),
        ):
            normalized = onboarder_helper.normalize_map_metadata(metadata)
            with self.assertRaisesRegex(onboarder_helper.ProcessingError, "scan count"):
                onboarder_helper.create_map_preview([self.png(2, 4, (1, 2, 3, 255))], normalized)
            with tempfile.TemporaryDirectory() as directory, patch.object(
                onboarder_helper, "OUTPUT_DIR", Path(directory) / "onboarded"
            ):
                with self.assertRaisesRegex(onboarder_helper.ProcessingError, "cover 1 by 2 inches"):
                    onboarder_helper.create_map_preview(
                        [self.png(4, 2, (1, 2, 3, 255)), self.png(4, 2, (1, 2, 3, 255))],
                        normalized,
                    )

    def test_map_upload_endpoint_accepts_ordered_multipart_scans(self):
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            metadata = {
                "topic": "Map",
                "brand": "Archive",
                "date": "",
                "type": "Map",
                "orientation": "horizontal",
                "columns": 2,
                "rows": 1,
                "sourceDpi": 2,
            }
            boundary = "retrospreads-map-test"
            body = b""
            for index, color in enumerate(((240, 20, 20, 255), (20, 40, 240, 255))):
                body += (
                    f"--{boundary}\r\n"
                    f'Content-Disposition: form-data; name="files"; filename="scan-{index}.png"\r\n'
                    "Content-Type: image/png\r\n\r\n"
                ).encode() + self.png(4, 2, color) + b"\r\n"
            body += (
                f"--{boundary}\r\n"
                'Content-Disposition: form-data; name="metadata"\r\n'
                "Content-Type: text/plain; charset=utf-8\r\n\r\n"
            ).encode() + json.dumps(metadata).encode() + b"\r\n"
            body += f"--{boundary}--\r\n".encode()

            with (
                patch.object(onboarder_helper, "SOURCE_DPI", 2),
                patch.object(onboarder_helper, "SHEET_INCHES", (1, 2)),
                patch.object(onboarder_helper, "TILE_DPI_LEVELS", (1, 2)),
                patch.object(onboarder_helper, "TILE_SIZE", (2, 2)),
                patch.object(onboarder_helper, "THUMBNAIL_MAX_SIDES", (4, 8)),
                patch.object(onboarder_helper, "OUTPUT_DIR", root / "onboarded"),
                patch.object(onboarder_helper.OnboarderHandler, "log_message"),
            ):
                server = HTTPServer(("127.0.0.1", 0), onboarder_helper.OnboarderHandler)
                thread = Thread(target=server.serve_forever)
                thread.start()
                try:
                    connection = HTTPConnection("127.0.0.1", server.server_port, timeout=5)
                    connection.request(
                        "POST",
                        "/api/previews/map",
                        body,
                        {
                            "Origin": "http://localhost:5173",
                            "Content-Type": f"multipart/form-data; boundary={boundary}",
                        },
                    )
                    response = connection.getresponse()
                    preview = json.loads(response.read())
                    self.assertEqual(response.status, 201)
                    connection.request(
                        "POST",
                        f"/api/previews/{preview['previewId']}/tiles",
                        headers={"Origin": "http://localhost:5173"},
                    )
                    tiled_response = connection.getresponse()
                    tiled = json.loads(tiled_response.read())
                    self.assertEqual(tiled_response.status, 200)
                    self.assertEqual(tiled["item"]["type"], "Map")
                    connection.close()
                finally:
                    server.shutdown()
                    server.server_close()
                    thread.join()


if __name__ == "__main__":
    unittest.main()
