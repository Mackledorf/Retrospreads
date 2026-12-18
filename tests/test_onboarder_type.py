import json
import tempfile
import unittest
from io import BytesIO
from pathlib import Path
from unittest.mock import patch

from PIL import Image

from scripts import onboarder_helper


class OnboarderTypeTests(unittest.TestCase):
    def test_type_is_optional_and_must_be_single_text(self):
        self.assertEqual(onboarder_helper.normalize_metadata({"title": "Scan"})["type"], "")
        for value in (["Map"], "Map, Sticker"):
            with self.subTest(value=value), self.assertRaises(onboarder_helper.ProcessingError):
                onboarder_helper.normalize_metadata({"title": "Scan", "type": value})

    def test_type_survives_preview_and_save(self):
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            items_path = root / "items.json"
            items_path.write_text("[]", encoding="utf-8")
            metadata = onboarder_helper.normalize_metadata(
                {"title": "Scan", "type": " Map ", "tags": ["Florida", "Golf"]}
            )
            with (
                patch.object(onboarder_helper, "OUTPUT_DIR", root / "onboarded"),
                patch.object(onboarder_helper, "ITEMS_PATH", items_path),
                patch.object(
                    onboarder_helper,
                    "crop_transparent_scan",
                    return_value=Image.new("RGBA", (10, 10), (0, 0, 0, 255)),
                ),
            ):
                preview = onboarder_helper.create_preview(b"", metadata)
                preview_id = preview["previewId"]
                result = onboarder_helper.create_preview_tiles(preview_id)
                self.assertEqual(result["item"]["type"], "Map")
                self.assertEqual(result["item"]["thumbnailVariants"][0]["width"], 10)
                self.assertTrue(
                    (root / "onboarded" / preview_id / "thumbnail-1024.webp").is_file()
                )
                onboarder_helper.save_preview(preview_id)

            saved = json.loads(items_path.read_text(encoding="utf-8"))
            self.assertEqual(saved[0]["type"], "Map")
            self.assertEqual(saved[0]["tags"], ["Florida", "Golf"])
            self.assertEqual(saved[0]["thumbnailVariants"], result["item"]["thumbnailVariants"])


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
            metadata = onboarder_helper.normalize_metadata({"title": "Scan"})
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

            crop.assert_called_once_with(b"scan", 400)
            self.assertEqual((item["widthInches"], item["heightInches"]), (1, 0.5))
            self.assertEqual((item["tileConfig"]["width"], item["tileConfig"]["height"]), (400, 200))
            self.assertNotIn("sourceDpi", item)

    def test_crop_and_tiles_preserve_precise_dimensions(self):
        with tempfile.TemporaryDirectory() as directory:
            metadata = onboarder_helper.normalize_metadata({"title": "Scan"})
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
                onboarder_helper.normalize_metadata({"title": "Scan", "sourceDpi": dpi})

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


if __name__ == "__main__":
    unittest.main()
