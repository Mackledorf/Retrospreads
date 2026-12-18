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
from math import ceil
from pathlib import Path
from urllib.parse import urlparse

from PIL import Image, UnidentifiedImageError


ROOT_DIR = Path(__file__).resolve().parents[1]
ITEMS_PATH = ROOT_DIR / "public" / "items.json"
OUTPUT_DIR = ROOT_DIR / "public" / "onboarded-items"
SHEET_INCHES = (11, 17)
SOURCE_DPI = 400
TILE_DPI_LEVELS = (200, 400)
TILE_SIZE = (2550, 1650)
TILE_QUALITY = 85
THUMBNAIL_MAX_SIDES = (1024, 3072)
LOGGER = logging.getLogger("onboarder")


class ProcessingError(Exception):
    pass


def normalize_metadata(value: object) -> dict[str, object]:
    if not isinstance(value, dict):
        raise ProcessingError("Item details are missing or invalid.")

    title = value.get("title")
    date = value.get("date", "")
    description = value.get("description", "")
    print_type = value.get("type", "")
    tags = value.get("tags", [])
    source_dpi = value.get("sourceDpi", SOURCE_DPI)
    if not isinstance(title, str) or not title.strip():
        raise ProcessingError("Enter a title.")
    if not isinstance(date, str) or not isinstance(description, str):
        raise ProcessingError("Date and description must be text.")
    if not isinstance(print_type, str):
        raise ProcessingError("Type must be text.")
    if "," in print_type:
        raise ProcessingError("Enter one type without commas.")
    if not isinstance(tags, list) or not all(isinstance(tag, str) for tag in tags):
        raise ProcessingError("Tags must be a list of words.")
    if type(source_dpi) is not int or source_dpi != SOURCE_DPI:
        raise ProcessingError("Scans must be 400 DPI.")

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
        "type": print_type.strip(),
        "tags": clean_tags,
        "sourceDpi": source_dpi,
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


def crop_transparent_scan(upload: bytes, source_dpi: int) -> Image.Image:
    try:
        source = Image.open(BytesIO(upload))
    except UnidentifiedImageError as error:
        raise ProcessingError("Choose a valid PNG scan.") from error

    with source:
        if source.format != "PNG":
            raise ProcessingError("The scan must be a PNG.")
        short_side, long_side = (side * source_dpi for side in SHEET_INCHES)
        sheet_width, sheet_height = (
            (long_side, short_side)
            if source.width >= source.height
            else (short_side, long_side)
        )
        if source.width < sheet_width or source.height < sheet_height:
            raise ProcessingError(
                "The PNG must cover an 11 by 17 inch sheet at 400 DPI."
            )
        if source.mode not in ("RGBA", "LA") and "transparency" not in source.info:
            raise ProcessingError("The PNG must have a transparent background.")

        left = (source.width - sheet_width) // 2
        top = (source.height - sheet_height) // 2
        rgba = source.crop(
            (left, top, left + sheet_width, top + sheet_height)
        ).convert("RGBA")
        bounds = rgba.getchannel("A").getbbox()
        if bounds is None:
            raise ProcessingError("The PNG is fully transparent.")
        return rgba.crop(bounds)


def get_level_dimensions(
    width: int, height: int, dpi: int, source_dpi: int
) -> tuple[int, int]:
    return (
        max(1, (width * dpi + source_dpi - 1) // source_dpi),
        max(1, (height * dpi + source_dpi - 1) // source_dpi),
    )


def write_webp_tiles(image: Image.Image, tile_dir: Path) -> int:
    width, height = image.size
    tile_width, tile_height = TILE_SIZE
    columns = ceil(width / tile_width)
    rows = ceil(height / tile_height)
    tile_dir.mkdir(parents=True, exist_ok=True)

    for tile_y in range(rows):
        for tile_x in range(columns):
            left = tile_x * tile_width
            top = tile_y * tile_height
            tile = image.crop(
                (
                    left,
                    top,
                    min(width, left + tile_width),
                    min(height, top + tile_height),
                )
            )
            tile.save(
                tile_dir / f"{tile_x}_{tile_y}.webp",
                format="WEBP",
                quality=TILE_QUALITY,
                method=6,
            )

    return columns * rows


def write_tile_levels(
    image: Image.Image, tile_dir: Path, source_dpi: int
) -> dict[int, int]:
    tile_counts: dict[int, int] = {}
    for level, dpi in enumerate(TILE_DPI_LEVELS):
        dimensions = get_level_dimensions(image.width, image.height, dpi, source_dpi)
        level_image = image.resize(dimensions, Image.Resampling.LANCZOS)
        tile_counts[dpi] = write_webp_tiles(level_image, tile_dir / str(level))
    return tile_counts


def write_explorer_thumbnails(
    image: Image.Image, directory: Path, public_dir: str
) -> list[dict[str, object]]:
    variants: list[dict[str, object]] = []
    previous_size: tuple[int, int] | None = None
    for max_side in THUMBNAIL_MAX_SIDES:
        thumbnail = image.copy()
        thumbnail.thumbnail((max_side, max_side), Image.Resampling.LANCZOS)
        if thumbnail.size == previous_size:
            continue
        filename = f"thumbnail-{max_side}.webp"
        thumbnail.save(
            directory / filename,
            format="WEBP",
            quality=TILE_QUALITY,
            method=6,
        )
        variants.append({"src": f"{public_dir}/{filename}", "width": thumbnail.width})
        previous_size = thumbnail.size
    return variants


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
    source_dpi = metadata["sourceDpi"]
    if type(source_dpi) is not int or source_dpi != SOURCE_DPI:
        raise ProcessingError("Scans must be 400 DPI.")
    image = crop_transparent_scan(upload, source_dpi)
    preview_id = uuid.uuid4().hex
    preview_dir = get_preview_directory(preview_id)
    width, height = image.size
    level_width, level_height = get_level_dimensions(
        width, height, TILE_DPI_LEVELS[-1], source_dpi
    )
    public_dir = f"/onboarded-items/{preview_id}"

    try:
        preview_dir.mkdir(parents=True, exist_ok=False)
        image.save(preview_dir / "source.png", format="PNG", dpi=(source_dpi, source_dpi))
        item: dict[str, object] = {
            "id": preview_id,
            **{key: value for key, value in metadata.items() if key != "sourceDpi"},
            "imagePath": f"{public_dir}/thumbnail-1024.webp",
            "archiveSourcePath": f"{public_dir}/source.png",
            "tileConfig": {
                "width": level_width,
                "height": level_height,
                "tileWidth": TILE_SIZE[0],
                "tileHeight": TILE_SIZE[1],
                "tileOverlap": 0,
                "tilesUrl": f"{public_dir}/tiles/",
                "fileFormat": "webp",
                "minLevel": 0,
                "maxLevel": len(TILE_DPI_LEVELS) - 1,
            },
            "widthInches": round(width / source_dpi, 2),
            "heightInches": round(height / source_dpi, 2),
            "cropWidth": width,
            "cropHeight": height,
            "tileLevelCount": len(TILE_DPI_LEVELS),
        }
        write_json_atomically(
            preview_dir / "preview.json",
            {"status": "cropped", "item": item, "sourceDpi": source_dpi},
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
    source_dpi = manifest.get("sourceDpi", SOURCE_DPI)
    if type(source_dpi) is not int or source_dpi != SOURCE_DPI:
        raise ProcessingError("The preview DPI is invalid.")

    tile_dir = preview_dir / "tiles"
    if tile_dir.exists():
        shutil.rmtree(tile_dir)

    with Image.open(preview_dir / "source.png") as source:
        image = source.convert("RGBA")
    write_tile_levels(image, tile_dir, source_dpi)
    item["thumbnailVariants"] = write_explorer_thumbnails(
        image, preview_dir, f"/onboarded-items/{preview_id}"
    )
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
