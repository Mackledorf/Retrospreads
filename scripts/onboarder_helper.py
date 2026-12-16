"""Local image-processing helper for the Onboarder."""

from __future__ import annotations

import json
import logging
import re
import shutil
import uuid
from email import policy
from email.parser import BytesParser
from http.server import BaseHTTPRequestHandler, HTTPServer
from io import BytesIO
from math import ceil, log2
from pathlib import Path
from urllib.parse import urlparse

from PIL import Image, UnidentifiedImageError


ROOT_DIR = Path(__file__).resolve().parents[1]
ITEMS_PATH = ROOT_DIR / "public" / "items.json"
OUTPUT_DIR = ROOT_DIR / "public" / "onboarded-items"
IMAGE_WIDTH = 6600
IMAGE_HEIGHT = 10200
IMAGE_DPI = 600
TILE_SIZE = 512
TILE_OVERLAP = 1
LOWEST_LEVEL_SIZE = 1000
LOGGER = logging.getLogger("onboarder")


class ProcessingError(Exception):
    pass


def normalize_metadata(value: object) -> dict[str, object]:
    if not isinstance(value, dict):
        raise ProcessingError("Item details are missing or invalid.")

    title = value.get("title")
    date = value.get("date", "")
    description = value.get("description", "")
    tags = value.get("tags", [])
    if not isinstance(title, str) or not title.strip():
        raise ProcessingError("Enter a title.")
    if not isinstance(date, str) or not isinstance(description, str):
        raise ProcessingError("Date and description must be text.")
    if not isinstance(tags, list) or not all(isinstance(tag, str) for tag in tags):
        raise ProcessingError("Tags must be a list of words.")

    clean_tags: list[str] = []
    seen_tags: set[str] = set()
    for tag in tags:
        clean_tag = tag.strip()
        normalized_tag = clean_tag.casefold()
        if clean_tag and normalized_tag not in seen_tags:
            clean_tags.append(clean_tag)
            seen_tags.add(normalized_tag)

    return {
        "title": title.strip(),
        "date": date.strip(),
        "description": description.strip(),
        "tags": clean_tags,
    }


def read_multipart_request(
    handler: BaseHTTPRequestHandler,
) -> tuple[bytes, dict[str, object]]:
    try:
        content_length = int(handler.headers.get("Content-Length", "0"))
    except ValueError as error:
        raise ProcessingError("The uploaded file could not be read.") from error

    if content_length <= 0:
        raise ProcessingError("Choose a PNG scan.")

    content_type = handler.headers.get("Content-Type", "")
    body = handler.rfile.read(content_length)
    if len(body) != content_length:
        raise ProcessingError("The uploaded file did not finish transferring.")

    envelope = (
        f"Content-Type: {content_type}\r\n"
        "MIME-Version: 1.0\r\n\r\n"
    ).encode("ascii") + body
    message = BytesParser(policy=policy.default).parsebytes(envelope)
    if not message.is_multipart():
        raise ProcessingError("The upload must include a PNG file.")

    upload: bytes | None = None
    metadata_text: str | None = None
    for part in message.iter_parts():
        name = part.get_param("name", header="content-disposition")
        if name == "file":
            upload = part.get_payload(decode=True)
        elif name == "metadata":
            metadata_text = part.get_content()

    if not upload:
        raise ProcessingError("Choose a PNG scan.")
    if metadata_text is None:
        raise ProcessingError("Item details are missing.")

    try:
        metadata_value: object = json.loads(metadata_text)
    except json.JSONDecodeError as error:
        raise ProcessingError("Item details are invalid.") from error

    return upload, normalize_metadata(metadata_value)


def crop_transparent_scan(upload: bytes) -> Image.Image:
    try:
        source = Image.open(BytesIO(upload))
    except UnidentifiedImageError as error:
        raise ProcessingError("Choose a valid PNG scan.") from error

    with source:
        if source.format != "PNG":
            raise ProcessingError("The scan must be a PNG.")
        if source.size != (IMAGE_WIDTH, IMAGE_HEIGHT):
            raise ProcessingError("The PNG must be 6600 by 10200 pixels.")
        if source.mode not in ("RGBA", "LA") and "transparency" not in source.info:
            raise ProcessingError("The PNG must have a transparent background.")

        rgba = source.convert("RGBA")
        bounds = rgba.getchannel("A").getbbox()
        if bounds is None:
            raise ProcessingError("The PNG is fully transparent.")
        return rgba.crop(bounds)


def get_tile_levels(width: int, height: int) -> tuple[int, int]:
    longest_side = max(width, height)
    max_level = ceil(log2(longest_side))
    if longest_side <= LOWEST_LEVEL_SIZE:
        return max_level, max_level

    levels_to_reduce = ceil(log2(longest_side / LOWEST_LEVEL_SIZE))
    min_level = max(0, max_level - levels_to_reduce)
    return min_level, max_level


def write_tile_pyramid(image: Image.Image, tile_dir: Path, dzi_path: Path) -> int:
    width, height = image.size
    min_level, max_level = get_tile_levels(width, height)
    tile_count = 0

    for level in range(min_level, max_level + 1):
        scale = 2 ** (level - max_level)
        level_width = max(1, ceil(width * scale))
        level_height = max(1, ceil(height * scale))
        level_image = (
            image
            if level == max_level
            else image.resize(
                (level_width, level_height),
                Image.Resampling.LANCZOS,
            )
        )
        level_dir = tile_dir / str(level)
        level_dir.mkdir(parents=True, exist_ok=True)

        for tile_y, top in enumerate(range(0, level_height, TILE_SIZE)):
            for tile_x, left in enumerate(range(0, level_width, TILE_SIZE)):
                crop_left = max(0, left - (TILE_OVERLAP if tile_x > 0 else 0))
                crop_top = max(0, top - (TILE_OVERLAP if tile_y > 0 else 0))
                crop_right = min(
                    level_width,
                    left
                    + TILE_SIZE
                    + (
                        TILE_OVERLAP
                        if left + TILE_SIZE < level_width
                        else 0
                    ),
                )
                crop_bottom = min(
                    level_height,
                    top
                    + TILE_SIZE
                    + (
                        TILE_OVERLAP
                        if top + TILE_SIZE < level_height
                        else 0
                    ),
                )
                tile = level_image.crop(
                    (crop_left, crop_top, crop_right, crop_bottom)
                )
                tile.save(
                    level_dir / f"{tile_x}_{tile_y}.png",
                    format="PNG",
                    optimize=True,
                )
                tile_count += 1

    dzi_path.write_text(
        '<?xml version="1.0" encoding="UTF-8"?>\n'
        '<Image TileSize="512" Overlap="1" Format="png" '
        'xmlns="http://schemas.microsoft.com/deepzoom/2008">\n'
        f'  <Size Width="{width}" Height="{height}"/>\n'
        "</Image>\n",
        encoding="utf-8",
    )
    return tile_count


def write_json_atomically(path: Path, value: object) -> None:
    temporary_path = path.with_name(f".{path.name}.{uuid.uuid4().hex}.tmp")
    try:
        temporary_path.write_text(
            json.dumps(value, ensure_ascii=False, indent=2) + "\n",
            encoding="utf-8",
        )
        temporary_path.replace(path)
    finally:
        temporary_path.unlink(missing_ok=True)


def read_items() -> list[dict[str, object]]:
    try:
        items = json.loads(ITEMS_PATH.read_text(encoding="utf-8"))
    except (OSError, json.JSONDecodeError) as error:
        raise ProcessingError("The archive data file could not be read.") from error
    if not isinstance(items, list) or not all(isinstance(item, dict) for item in items):
        raise ProcessingError("The archive data file is invalid.")
    return items


def get_preview_directory(preview_id: str) -> Path:
    if not re.fullmatch(r"[0-9a-f]{32}", preview_id):
        raise ProcessingError("The preview could not be found.")
    return OUTPUT_DIR / preview_id


def read_preview(preview_dir: Path) -> dict[str, object]:
    manifest_path = preview_dir / "preview.json"
    if not preview_dir.is_dir() or not manifest_path.is_file():
        raise ProcessingError("The preview could not be found.")
    try:
        manifest = json.loads(manifest_path.read_text(encoding="utf-8"))
    except (OSError, json.JSONDecodeError) as error:
        raise ProcessingError("The preview data could not be read.") from error
    if not isinstance(manifest, dict):
        raise ProcessingError("The preview data is invalid.")
    return manifest


def create_preview(upload: bytes, metadata: dict[str, object]) -> dict[str, object]:
    image = crop_transparent_scan(upload)
    preview_id = uuid.uuid4().hex
    preview_dir = get_preview_directory(preview_id)
    tile_dir = preview_dir / "scan_files"
    width, height = image.size
    min_level, max_level = get_tile_levels(width, height)
    public_dir = f"/onboarded-items/{preview_id}"

    try:
        preview_dir.mkdir(parents=True, exist_ok=False)
        image.save(preview_dir / "source.png", format="PNG", dpi=(IMAGE_DPI, IMAGE_DPI))
        item: dict[str, object] = {
            "id": preview_id,
            **metadata,
            "imagePath": f"{public_dir}/source.png",
            "tileSource": f"{public_dir}/scan.dzi",
            "tileConfig": {
                "width": width,
                "height": height,
                "tileSize": TILE_SIZE,
                "tileOverlap": TILE_OVERLAP,
                "tilesUrl": f"{public_dir}/scan_files/",
                "fileFormat": "png",
                "minLevel": min_level,
                "maxLevel": max_level,
            },
            "widthInches": round(width / IMAGE_DPI, 2),
            "heightInches": round(height / IMAGE_DPI, 2),
            "cropWidth": width,
            "cropHeight": height,
            "tileLevelCount": max_level - min_level + 1,
        }
        write_json_atomically(
            preview_dir / "preview.json",
            {"status": "cropped", "item": item},
        )
    except OSError:
        if preview_dir.exists():
            shutil.rmtree(preview_dir)
        raise

    return {
        "previewId": preview_id,
        "cropWidth": width,
        "cropHeight": height,
        "widthInches": item["widthInches"],
        "heightInches": item["heightInches"],
        "tileLevelCount": item["tileLevelCount"],
    }


def create_preview_tiles(preview_id: str) -> dict[str, object]:
    preview_dir = get_preview_directory(preview_id)
    manifest = read_preview(preview_dir)
    if manifest.get("status") != "cropped":
        raise ProcessingError("The preview is not ready for tile creation.")
    item = manifest.get("item")
    if not isinstance(item, dict):
        raise ProcessingError("The preview data is invalid.")

    tile_dir = preview_dir / "scan_files"
    if tile_dir.exists():
        shutil.rmtree(tile_dir)
    (preview_dir / "scan.dzi").unlink(missing_ok=True)

    with Image.open(preview_dir / "source.png") as source:
        image = source.convert("RGBA")
    write_tile_pyramid(image, tile_dir, preview_dir / "scan.dzi")
    manifest["status"] = "ready"
    write_json_atomically(preview_dir / "preview.json", manifest)

    return {"item": item}


def save_preview(preview_id: str) -> None:
    preview_dir = get_preview_directory(preview_id)
    manifest = read_preview(preview_dir)
    item = manifest.get("item")
    if manifest.get("status") != "ready" or not isinstance(item, dict):
        raise ProcessingError("Process the scan before saving it.")

    items = read_items()
    if any(existing.get("id") == preview_id for existing in items):
        raise ProcessingError("This scan has already been saved.")

    items.append(item)
    try:
        write_json_atomically(ITEMS_PATH, items)
    except OSError as error:
        raise ProcessingError("The item could not be saved.") from error


class OnboarderHandler(BaseHTTPRequestHandler):
    def send_json(self, status: int, value: object) -> None:
        body = json.dumps(value, ensure_ascii=False).encode("utf-8")
        self.send_response(status)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def do_GET(self) -> None:
        if urlparse(self.path).path == "/api/health":
            self.send_json(200, {"status": "ready"})
            return
        self.send_json(404, {"error": "Endpoint not found."})

    def do_POST(self) -> None:
        path = urlparse(self.path).path
        try:
            if path == "/api/previews/crop":
                upload, metadata = read_multipart_request(self)
                self.send_json(201, create_preview(upload, metadata))
                return

            match = re.fullmatch(r"/api/previews/([0-9a-f]{32})/tiles", path)
            if match:
                self.send_json(200, create_preview_tiles(match.group(1)))
                return

            match = re.fullmatch(r"/api/previews/([0-9a-f]{32})/save", path)
            if match:
                save_preview(match.group(1))
                self.send_json(200, {"saved": True})
                return

            self.send_json(404, {"error": "Endpoint not found."})
        except ProcessingError as error:
            self.send_json(400, {"error": str(error)})
        except (OSError, ValueError, UnidentifiedImageError) as error:
            LOGGER.exception("Onboarder processing failed.")
            self.send_json(500, {"error": f"Processing failed: {error}"})

    def do_DELETE(self) -> None:
        path = urlparse(self.path).path
        match = re.fullmatch(r"/api/previews/([0-9a-f]{32})", path)
        if not match:
            self.send_json(404, {"error": "Preview not found."})
            return

        preview_id = match.group(1)
        try:
            if any(item.get("id") == preview_id for item in read_items()):
                self.send_json(409, {"error": "A saved item cannot be discarded."})
                return
            preview_dir = get_preview_directory(preview_id)
            if not preview_dir.is_dir():
                raise ProcessingError("The preview could not be found.")
            shutil.rmtree(preview_dir)
            self.send_json(200, {"discarded": True})
        except ProcessingError as error:
            self.send_json(404, {"error": str(error)})
        except OSError as error:
            LOGGER.exception("Onboarder preview cleanup failed.")
            self.send_json(500, {"error": f"Preview cleanup failed: {error}"})

    def log_message(self, format: str, *args: object) -> None:
        LOGGER.info("%s - %s", self.address_string(), format % args)


def main() -> None:
    OUTPUT_DIR.mkdir(parents=True, exist_ok=True)
    logging.basicConfig(level=logging.INFO, format="%(message)s")
    server = HTTPServer(("127.0.0.1", 8001), OnboarderHandler)
    print("Onboarder helper ready at http://127.0.0.1:8001")
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        print("\nOnboarder helper stopped.")
    finally:
        server.server_close()


if __name__ == "__main__":
    main()
