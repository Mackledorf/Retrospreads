"""Local image-processing helper for the Onboarder."""

from __future__ import annotations

import hashlib
import json
import logging
import re
import shutil
import tempfile
import time
import unicodedata
import uuid
from email import policy
from email.parser import BytesParser
from http.server import BaseHTTPRequestHandler, HTTPServer
from io import BytesIO
from math import ceil, cos, floor, isfinite, radians, sin
from pathlib import Path
from urllib.parse import parse_qs, urlparse
from urllib.error import HTTPError, URLError
from urllib.request import HTTPRedirectHandler, Request, build_opener

from PIL import Image, ImageChops, ImageFilter, ImageOps, ImageStat, UnidentifiedImageError

from scripts import arena


ROOT_DIR = Path(__file__).resolve().parents[1]
ITEMS_PATH = ROOT_DIR / "public" / "items.json"
OUTPUT_DIR = ROOT_DIR / "public" / "onboarded-items"
THUMBNAILS_DIR = ROOT_DIR / "public" / "scan-thumbnails"
SHEET_INCHES = (11, 17)
SOURCE_DPI = 400
TILE_DPI_LEVELS = (200, 400)
TILE_SIZE = (2550, 1650)
TILE_QUALITY = 85
THUMBNAIL_MAX_SIDES = (1024, 3072)
MAX_MAP_SCANS = 12
MAX_MAP_UPLOAD_BYTES = 512 * 1024 * 1024
MAX_MAP_PIXELS = 360_000_000
LOGGER = logging.getLogger("onboarder")
PREVIEW_IMAGES: dict[str, Image.Image] = {}
SOLID_ALPHA_THRESHOLD = 128


class ProcessingError(Exception):
    pass


def normalize_metadata(value: object) -> dict[str, object]:
    if not isinstance(value, dict):
        raise ProcessingError("Item details are missing or invalid.")

    if "spreads" in value:
        title = value.get("sourceTitle")
        source_brand = value.get("sourceBrand", "")
        source_year = value.get("sourceYear", "")
        source_type = value.get("sourceType", "")
        spreads = value.get("spreads")
        rotation = value.get("rotation", 0)
        if isinstance(rotation, bool) or not isinstance(rotation, (int, float)) or not isfinite(rotation):
            raise ProcessingError("Enter a valid rotation in degrees.")
        if not isinstance(title, str) or not title.strip():
            raise ProcessingError("Enter a source title.")
        if not isinstance(source_brand, str) or not isinstance(source_year, str) or not isinstance(source_type, str):
            raise ProcessingError("The source details are invalid.")
        source_brand, source_year, source_type = source_brand.strip(), source_year.strip(), source_type.strip()
        if source_year and not re.fullmatch(r"[0-9]{4}s?", source_year):
            raise ProcessingError("Enter a four-digit source year, optionally followed by s.")
        if "," in source_type:
            raise ProcessingError("Enter one source type without commas.")
        if not isinstance(spreads, list) or not spreads:
            raise ProcessingError("Enter at least one spread.")
        if any(not isinstance(spread, dict) or "spreads" in spread for spread in spreads):
            raise ProcessingError("The spread details are invalid.")
        normalized = [normalize_metadata(spread) for spread in spreads]
        for spread in normalized:
            if spread["date"] and not re.fullmatch(r"[0-9]{4}s?", str(spread["date"])):
                raise ProcessingError("Enter a four-digit year, optionally followed by s, for every spread.")
            if not spread["type"]:
                raise ProcessingError("Enter a type for every spread.")
            spread["date"] = source_year
        return {
            "sourceTitle": title.strip(), "sourceBrand": source_brand, "sourceYear": source_year,
            "sourceType": source_type, "spreads": normalized, "sourceDpi": SOURCE_DPI, "rotation": rotation % 360,
        }

    topic = value.get("topic")
    brand = value.get("brand")
    date = value.get("date", "")
    description = value.get("description", "")
    print_type = value.get("type", "")
    source_dpi = value.get("sourceDpi", SOURCE_DPI)
    if not isinstance(topic, str) or not topic.strip():
        raise ProcessingError("Enter a topic.")
    if not isinstance(brand, str) or not brand.strip():
        raise ProcessingError("Enter a brand.")
    if not isinstance(date, str) or not isinstance(description, str):
        raise ProcessingError("Date and description must be text.")
    if not isinstance(print_type, str):
        raise ProcessingError("Type must be text.")
    if "," in print_type:
        raise ProcessingError("Enter one type without commas.")
    if type(source_dpi) is not int or source_dpi != SOURCE_DPI:
        raise ProcessingError("Scans must be 400 DPI.")

    result = {
        "topic": topic.strip(),
        "brand": brand.strip(),
        "date": date.strip(),
        "description": description.strip(),
        "type": print_type.strip(),
        "sourceDpi": source_dpi,
    }
    if "rotation" in value:
        rotation = value["rotation"]
        if isinstance(rotation, bool) or not isinstance(rotation, (int, float)) or not isfinite(rotation):
            raise ProcessingError("Enter a valid rotation in degrees.")
        result["rotation"] = rotation % 360
    return result


def normalize_map_metadata(value: object) -> dict[str, object]:
    if not isinstance(value, dict):
        raise ProcessingError("Map details are missing or invalid.")

    orientation = value.get("orientation")
    columns = value.get("columns")
    rows = value.get("rows")
    if orientation not in ("vertical", "horizontal"):
        raise ProcessingError("Choose vertical or horizontal scans.")
    if type(columns) is not int or type(rows) is not int or columns < 1 or rows < 1:
        raise ProcessingError("Enter a valid map scan grid.")
    if columns * rows > MAX_MAP_SCANS:
        raise ProcessingError(f"A map can use up to {MAX_MAP_SCANS} scans.")

    date = value.get("date", "")
    if not isinstance(date, str) or (date and not re.fullmatch(r"[0-9]{4}s?", date)):
        raise ProcessingError("Enter a four-digit map year, optionally followed by s.")
    if value.get("type") != "Map":
        raise ProcessingError("The map type is invalid.")

    item = normalize_metadata({
        "topic": value.get("topic"),
        "brand": value.get("brand"),
        "date": date,
        "description": "",
        "type": "Map",
        "sourceDpi": value.get("sourceDpi", SOURCE_DPI),
    })
    return {
        **item,
        "orientation": orientation,
        "columns": columns,
        "rows": rows,
    }


def read_multipart_request(
    handler: BaseHTTPRequestHandler, *, replacement: bool = False,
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

    if replacement:
        if not isinstance(metadata_value, dict):
            raise ProcessingError("Replacement details are invalid.")
        return upload, metadata_value
    return upload, normalize_metadata(metadata_value)


def read_map_multipart_request(
    handler: BaseHTTPRequestHandler,
) -> tuple[list[bytes], dict[str, object]]:
    try:
        content_length = int(handler.headers.get("Content-Length", "0"))
    except ValueError as error:
        raise ProcessingError("The map upload could not be read.") from error
    if content_length <= 0 or content_length > MAX_MAP_UPLOAD_BYTES:
        raise ProcessingError("Map uploads cannot exceed 512 MB.")

    content_type = handler.headers.get("Content-Type", "")
    body = handler.rfile.read(content_length)
    if len(body) != content_length:
        raise ProcessingError("The map upload did not finish transferring.")
    envelope = (
        f"Content-Type: {content_type}\r\n"
        "MIME-Version: 1.0\r\n\r\n"
    ).encode("ascii") + body
    message = BytesParser(policy=policy.default).parsebytes(envelope)
    if not message.is_multipart():
        raise ProcessingError("The map upload must include PNG scans.")

    uploads: list[bytes] = []
    metadata_text: str | None = None
    for part in message.iter_parts():
        name = part.get_param("name", header="content-disposition")
        if name == "files":
            upload = part.get_payload(decode=True)
            if upload:
                uploads.append(upload)
        elif name == "metadata":
            if metadata_text is not None:
                raise ProcessingError("Map details were submitted more than once.")
            metadata_text = part.get_content()

    if not uploads:
        raise ProcessingError("Choose the map's PNG scans.")
    if len(uploads) > MAX_MAP_SCANS:
        raise ProcessingError(f"A map can use up to {MAX_MAP_SCANS} scans.")
    if metadata_text is None:
        raise ProcessingError("Map details are missing.")
    try:
        metadata_value: object = json.loads(metadata_text)
    except json.JSONDecodeError as error:
        raise ProcessingError("Map details are invalid.") from error
    metadata = normalize_map_metadata(metadata_value)
    if len(uploads) != metadata["columns"] * metadata["rows"]:
        raise ProcessingError("The selected scan count must match the map grid.")
    return uploads, metadata


def trim_transparent_image(image: Image.Image) -> tuple[Image.Image, tuple[int, int, int, int]]:
    rgba = image.convert("RGBA")
    solid = rgba.getchannel("A").point(
        lambda alpha: 255 if alpha >= SOLID_ALPHA_THRESHOLD else 0
    )
    solid = solid.filter(ImageFilter.MinFilter(3)).filter(ImageFilter.MaxFilter(3))
    bounds = solid.getbbox()
    solid.close()
    if rgba is not image:
        rgba.close()
    if bounds is None:
        raise ProcessingError("The PNG is fully transparent.")
    return image.crop(bounds), bounds


def find_solid_bounds(image: Image.Image) -> tuple[int, int, int, int]:
    rgba = image.convert("RGBA")
    solid = rgba.getchannel("A").point(
        lambda alpha: 255 if alpha >= SOLID_ALPHA_THRESHOLD else 0
    )
    solid = solid.filter(ImageFilter.MinFilter(3)).filter(ImageFilter.MaxFilter(3))
    bounds = solid.getbbox()
    solid.close()
    if rgba is not image:
        rgba.close()
    if bounds is None:
        raise ProcessingError("A map scan is fully transparent.")
    return bounds


def load_map_sheet(path: Path, orientation: str) -> Image.Image:
    try:
        source = Image.open(path)
    except UnidentifiedImageError as error:
        raise ProcessingError("Choose valid PNG map scans.") from error

    with source:
        if source.format != "PNG":
            raise ProcessingError("Every map scan must be a PNG.")
        if source.mode not in ("RGBA", "LA") and "transparency" not in source.info:
            raise ProcessingError("Every map scan must have a transparent background.")
        short_side, long_side = (side * SOURCE_DPI for side in SHEET_INCHES)
        sheet_width, sheet_height = (
            (short_side, long_side)
            if orientation == "vertical"
            else (long_side, short_side)
        )
        if source.width < sheet_width or source.height < sheet_height:
            width_inches, height_inches = (
                (SHEET_INCHES[0], SHEET_INCHES[1])
                if orientation == "vertical"
                else (SHEET_INCHES[1], SHEET_INCHES[0])
            )
            raise ProcessingError(
                f"Every scan must cover {width_inches} by {height_inches} inches at {SOURCE_DPI} PPI."
            )
        left = (source.width - sheet_width) // 2
        top = (source.height - sheet_height) // 2
        return source.crop((left, top, left + sheet_width, top + sheet_height)).convert("RGBA")


def trim_region_image(
    image: Image.Image, region: dict[str, float]
) -> tuple[Image.Image, dict[str, float]]:
    trimmed, bounds = trim_transparent_image(image)
    if bounds == (0, 0, image.width, image.height):
        trimmed.close()
        return image.copy(), {**region}
    left, top, right, bottom = bounds
    scale_x = region["width"] / image.width
    scale_y = region["height"] / image.height
    local_x = left * scale_x
    local_y = top * scale_y
    angle = radians(region.get("angle", 0))
    return trimmed, {
        **region,
        "x": region["x"] + local_x * cos(angle) - local_y * sin(angle),
        "y": region["y"] + local_x * sin(angle) + local_y * cos(angle),
        "width": (right - left) * scale_x,
        "height": (bottom - top) * scale_y,
    }


def crop_transparent_scan(upload: bytes, source_dpi: int, geometry: dict[str, object] | None = None) -> Image.Image:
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
        cropped, bounds = trim_transparent_image(rgba)
        if geometry is not None:
            geometry.update({
                "inputSize": [source.width, source.height],
                "sheet": [left, top, left + sheet_width, top + sheet_height],
                "crop": list(bounds),
            })
        rgba.close()
        return cropped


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
        try:
            temporary_path.unlink(missing_ok=True)
        except OSError:
            LOGGER.exception("Could not remove temporary archive file %s", temporary_path)


def read_items() -> list[dict[str, object]]:
    recover_source_edit()
    try:
        items = json.loads(ITEMS_PATH.read_text(encoding="utf-8"))
    except (OSError, UnicodeDecodeError, json.JSONDecodeError) as error:
        raise ProcessingError("The archive data file could not be read.") from error
    if not isinstance(items, list) or not all(isinstance(item, dict) for item in items):
        raise ProcessingError("The archive data file is invalid.")
    for item in items:
        if "title" in item:
            if "topic" in item and item["topic"] != item["title"]:
                raise ProcessingError("A scan has conflicting topic data.")
            item["topic"] = item.pop("title")
        if "tags" in item:
            tags = item.pop("tags")
            if not isinstance(tags, list) or not all(isinstance(tag, str) for tag in tags):
                raise ProcessingError("A scan has invalid old tags.")
            if len(tags) > 1:
                raise ProcessingError("A scan has multiple old tags; choose one brand before continuing.")
            brand = tags[0] if tags else ""
            if "brand" in item and item["brand"] != brand:
                raise ProcessingError("A scan has conflicting brand data.")
            item["brand"] = brand
    return items


def recover_source_edit() -> None:
    journal_path = OUTPUT_DIR / "source-edit.json"
    if not journal_path.exists():
        return
    try:
        journal = json.loads(journal_path.read_text(encoding="utf-8"))
        raw_items = ITEMS_PATH.read_bytes()
        current_items = json.loads(raw_items)
    except (OSError, UnicodeDecodeError, json.JSONDecodeError) as error:
        raise ProcessingError("The pending source edit could not be read.") from error
    if (not isinstance(journal, dict) or not isinstance(journal.get("items"), list) or
            not isinstance(journal.get("renames"), list) or not isinstance(journal.get("oldThumbnails"), list) or
            not isinstance(journal.get("originalHash"), str)):
        raise ProcessingError("The pending source edit is invalid.")
    if (hashlib.sha256(raw_items).hexdigest() != journal["originalHash"] and
            current_items != journal["items"]):
        raise ProcessingError("The archive changed during a pending source edit. Check the archive and Are.na before continuing.")
    try:
        if journal["renames"]:
            token = arena.access_token()
            for rename in journal["renames"]:
                if (not isinstance(rename, dict) or
                        not isinstance(rename.get("sourceId"), str) or
                        not re.fullmatch(r"[0-9a-f]{32}", rename["sourceId"]) or
                        type(rename.get("channelId")) is not int or rename["channelId"] <= 0 or
                        not isinstance(rename.get("oldTitle"), str) or
                        not isinstance(rename.get("title"), str) or not rename["title"]):
                    raise ProcessingError("The pending source edit is invalid.")
                path = f"channels/{rename['channelId']}"
                channel = arena.request_json("GET", path, token)
                metadata = channel.get("metadata")
                if not isinstance(metadata, dict) or metadata.get("retrospreads_id") != rename["sourceId"]:
                    raise ProcessingError("The Are.na channel does not match this source.")
                if channel.get("title") not in (rename["oldTitle"], rename["title"]):
                    raise ProcessingError("The Are.na channel title changed. Check Are.na before retrying.")
                if channel["title"] != rename["title"]:
                    result = arena.request_json("PUT", path, token, {"title": rename["title"]})
                    if result.get("title") != rename["title"]:
                        raise ProcessingError("Are.na returned an invalid source title. Retry to check the change.")
        latest_items = ITEMS_PATH.read_bytes()
        try:
            latest_data = json.loads(latest_items)
        except (UnicodeDecodeError, json.JSONDecodeError) as error:
            raise ProcessingError("The archive changed during a pending source edit. Check the archive and Are.na before continuing.") from error
        if (hashlib.sha256(latest_items).hexdigest() != journal["originalHash"] and
                latest_data != journal["items"]):
            raise ProcessingError("The archive changed during a pending source edit. Check the archive and Are.na before continuing.")
        if latest_data != journal["items"]:
            write_json_atomically(ITEMS_PATH, journal["items"])
        for entry in journal["oldThumbnails"]:
            if not isinstance(entry, dict) or not isinstance(entry.get("id"), str) or not isinstance(entry.get("paths"), list):
                raise ProcessingError("The pending source edit is invalid.")
            remove_old_thumbnails(entry["id"], entry["paths"])
        journal_path.unlink()
    except arena.ArenaError as error:
        raise ProcessingError(f"Source editing may be incomplete. Retry to finish it. {error}") from error
    except OSError as error:
        raise ProcessingError("Source editing may be incomplete. Retry to finish it.") from error


def create_item_slug(title: str, items: list[dict[str, object]]) -> str:
    normalized = unicodedata.normalize("NFC", title.lower())
    parts: list[str] = []
    current: list[str] = []
    for character in normalized:
        category = unicodedata.category(character)[0]
        if category in ("L", "N") or (category == "M" and current):
            current.append(character)
        elif category != "M" and current:
            parts.append("".join(current))
            current = []
    if current:
        parts.append("".join(current))
    base = "-".join(parts) or "scan"
    used = set()
    for item in items:
        previous = item.get("previousSlugs", [])
        if not isinstance(previous, list) or not all(isinstance(value, str) and value for value in previous):
            raise ProcessingError("The saved scan addresses are invalid.")
        used.update(value for value in (item.get("id"), item.get("slug"), *previous) if isinstance(value, str))
    slug = base
    suffix = 2
    while slug in used:
        slug = f"{base}-{suffix}"
        suffix += 1
    return slug


def edit_items(changes: object) -> list[dict[str, object]]:
    if not isinstance(changes, list) or not changes:
        raise ProcessingError("Choose at least one scan to edit.")
    recover_source_edit()
    try:
        original_hash = hashlib.sha256(ITEMS_PATH.read_bytes()).hexdigest()
    except OSError as error:
        raise ProcessingError("The archive data file could not be read.") from error
    items = read_items()
    try:
        if hashlib.sha256(ITEMS_PATH.read_bytes()).hexdigest() != original_hash:
            raise ProcessingError("The archive changed while preparing the edit. Retry the edit.")
    except OSError as error:
        raise ProcessingError("The archive data file could not be read.") from error
    edited = []
    area_changes = []
    seen = set()
    seen_sources = set()
    renames = []
    for change in changes:
        if not isinstance(change, dict) or "sourceId" not in change:
            continue
        if set(change) - {"sourceId", "title", "brand", "year", "type"}:
            raise ProcessingError("The source changes are invalid.")
        source_id = change["sourceId"]
        if not isinstance(source_id, str) or not re.fullmatch(r"[0-9a-f]{32}", source_id) or source_id in seen_sources:
            raise ProcessingError("The source changes are invalid.")
        seen_sources.add(source_id)
        siblings = [item for item in items if isinstance(item.get("source"), dict) and item["source"].get("id") == source_id]
        if not siblings:
            raise ProcessingError("A source could not be found.")
        source = siblings[0]["source"]
        updates = {}
        for field in ("title", "brand", "year", "type"):
            if field not in change:
                continue
            value = change[field]
            if not isinstance(value, str):
                raise ProcessingError("The source details are invalid.")
            value = value.strip()
            if field == "title" and not value:
                raise ProcessingError("Enter a source title.")
            if field == "year" and value and not re.fullmatch(r"[0-9]{4}s?", value):
                raise ProcessingError("Enter a four-digit source year, optionally followed by s.")
            if field == "type" and "," in value:
                raise ProcessingError("Enter one source type without commas.")
            updates[field] = value
        if "title" in updates and updates["title"] != source.get("title"):
            channel_id = siblings[0].get("arenaChannelId")
            if type(channel_id) is not int or channel_id <= 0 or not isinstance(source.get("title"), str):
                raise ProcessingError("The source's Are.na channel is invalid.")
            if any(item.get("arenaChannelId") != channel_id for item in siblings):
                raise ProcessingError("The source's Are.na channels do not match.")
            renames.append({"sourceId": source_id, "channelId": channel_id, "oldTitle": source["title"], "title": updates["title"]})
        for item in siblings:
            item["source"] = {**item["source"], **updates}
            if "year" in updates:
                date = item.get("date", "")
                year = updates["year"]
                match = re.search(r"\b[0-9]{4}s?\b", date) if isinstance(date, str) else None
                if not year or not match or match.group() != year:
                    item["date"] = year
            edited.append(item)
    for change in changes:
        if isinstance(change, dict) and "sourceId" in change:
            continue
        if not isinstance(change, dict) or set(change) - {"id", "topic", "brand", "year", "type", "region"}:
            raise ProcessingError("The scan changes are invalid.")
        item_id = change.get("id")
        if not isinstance(item_id, str) or item_id in seen:
            raise ProcessingError("The scan changes are invalid.")
        seen.add(item_id)
        item = next((entry for entry in items if entry.get("id") == item_id), None)
        if item is None:
            raise ProcessingError("A scan could not be found.")
        if "region" in change:
            config = item.get("tileConfig")
            source = item.get("source")
            if (not re.fullmatch(r"[0-9a-f]{32}", item_id) or not isinstance(config, dict) or
                    type(config.get("width")) is not int or type(config.get("height")) is not int):
                raise ProcessingError("This scan's source tiles are unavailable for editing.")
            if source is None:
                date = change.get("year", item.get("date", ""))
                match = re.search(r"\b[0-9]{4}s?\b", date) if isinstance(date, str) else None
                source = {
                    "id": item_id, "title": item.get("topic"),
                    "year": match.group() if match else "",
                    "widthInches": item.get("widthInches"), "heightInches": item.get("heightInches"),
                }
                if not match:
                    item["date"] = ""
            if (not isinstance(source, dict) or not isinstance(source.get("widthInches"), (int, float)) or
                    not isinstance(source.get("heightInches"), (int, float)) or
                    not isfinite(source["widthInches"]) or not isfinite(source["heightInches"]) or
                    source["widthInches"] <= 0 or source["heightInches"] <= 0):
                raise ProcessingError("This scan's source dimensions are unavailable for editing.")
            region = validate_region(change["region"], config["width"], config["height"])
            old_variants = item.get("thumbnailVariants", [])
            old_paths = [entry.get("src") for entry in old_variants if isinstance(entry, dict)] if isinstance(old_variants, list) else []
            old_paths.append(item.get("imagePath"))
            area_changes.append((item, {**source, "region": region}, config, old_paths))
        if "topic" in change:
            topic = change["topic"]
            if not isinstance(topic, str) or not topic.strip():
                raise ProcessingError("Enter a topic for each scan.")
            topic = topic.strip()
            if topic != item.get("topic"):
                previous = item.get("previousSlugs", [])
                if not isinstance(previous, list) or not all(isinstance(value, str) and value for value in previous):
                    raise ProcessingError("The saved scan addresses are invalid.")
                old_slug = item.get("slug")
                new_slug = create_item_slug(topic, [entry for entry in items if entry is not item])
                previous = [value for value in previous if value != new_slug]
                if isinstance(old_slug, str) and old_slug != new_slug and old_slug not in previous:
                    previous.append(old_slug)
                item["topic"] = topic
                item["slug"] = new_slug
                item["previousSlugs"] = previous
        if "year" in change:
            if item.get("source") is not None:
                raise ProcessingError("Change the source year instead of the spread year.")
            year = change["year"]
            if not isinstance(year, str) or not re.fullmatch(r"[0-9]{4}s?", year):
                raise ProcessingError("Enter a four-digit year, optionally followed by s.")
            item["date"] = year
        if "type" in change:
            print_type = change["type"]
            if not isinstance(print_type, str) or "," in print_type:
                raise ProcessingError("Enter one type without commas.")
            item["type"] = print_type.strip()
        if "brand" in change:
            brand = change["brand"]
            if not isinstance(brand, str):
                raise ProcessingError("The scan brand is invalid.")
            item["brand"] = brand.strip()
        if item not in edited:
            edited.append(item)
    staged = []
    try:
        for item, source, config, _ in area_changes:
            thumbnail_dir = THUMBNAILS_DIR / item["id"] / uuid.uuid4().hex
            thumbnail_dir.mkdir(parents=True, exist_ok=False)
            staged.append(thumbnail_dir)
            with crop_published_region(config, source["region"]) as untrimmed:
                cropped, tight_region = trim_region_image(untrimmed, source["region"])
                source = {**source, "region": tight_region}
                try:
                    variants = write_explorer_thumbnails(
                        cropped, thumbnail_dir, f"/scan-thumbnails/{item['id']}/{thumbnail_dir.name}"
                    )
                finally:
                    cropped.close()
            item["source"] = source
            item["widthInches"] = source["region"]["width"] * source["widthInches"] / config["width"]
            item["heightInches"] = source["region"]["height"] * source["heightInches"] / config["height"]
            item["thumbnailVariants"] = variants
            item["imagePath"] = variants[0]["src"]
        if renames:
            OUTPUT_DIR.mkdir(parents=True, exist_ok=True)
            write_json_atomically(OUTPUT_DIR / "source-edit.json", {
                "originalHash": original_hash,
                "items": items,
                "renames": renames,
                "oldThumbnails": [{"id": item["id"], "paths": old_paths} for item, _, _, old_paths in area_changes],
            })
            recover_source_edit()
        else:
            write_json_atomically(ITEMS_PATH, items)
    except (OSError, ProcessingError):
        if not (OUTPUT_DIR / "source-edit.json").exists():
            for directory in staged:
                try:
                    shutil.rmtree(directory)
                except OSError:
                    LOGGER.exception("Could not remove staged thumbnails at %s", directory)
        raise
    if not renames:
        for item, _, _, old_paths in area_changes:
            remove_old_thumbnails(item["id"], old_paths)
    return edited


def remove_old_thumbnails(item_id: str, paths: list[object]) -> None:
    root = THUMBNAILS_DIR / item_id
    prefix = f"/scan-thumbnails/{item_id}/"
    directories = set()
    for path in paths:
        if not isinstance(path, str) or not path.startswith(prefix):
            continue
        relative = path.removeprefix(prefix)
        if not re.fullmatch(r"(?:[0-9a-f]{32}/)?thumbnail-(?:1024|3072)\.webp", relative):
            continue
        candidate = root / relative
        try:
            if not candidate.resolve().is_relative_to(root.resolve()):
                continue
            candidate.unlink(missing_ok=True)
            if candidate.parent != root:
                directories.add(candidate.parent)
        except OSError:
            LOGGER.exception("Could not remove an old thumbnail at %s", candidate)
    for directory in directories:
        try:
            if directory.is_dir() and not any(directory.iterdir()):
                directory.rmdir()
        except OSError:
            LOGGER.exception("Could not remove an old thumbnail directory at %s", directory)


def tighten_saved_spread_regions() -> list[str]:
    items = read_items()
    staged: list[Path] = []
    old_paths: list[tuple[str, list[object]]] = []
    changed: list[str] = []
    try:
        for item in items:
            source = item.get("source")
            config = item.get("tileConfig")
            item_id = item.get("id")
            if (not isinstance(config, dict) or type(config.get("width")) is not int or
                    type(config.get("height")) is not int or not isinstance(item_id, str) or
                    not re.fullmatch(r"[0-9a-f]{32}", item_id)):
                raise ProcessingError("A saved spread cannot be trimmed because its source data is invalid.")
            if source is None:
                region = {"x": 0, "y": 0, "width": config["width"], "height": config["height"]}
            elif not isinstance(source, dict) or not isinstance(source.get("region"), dict):
                raise ProcessingError("A saved spread cannot be trimmed because its area is invalid.")
            else:
                region = source["region"]
            validate_region(region, config["width"], config["height"])
            with crop_published_region(config, region) as untrimmed:
                cropped, tight_region = trim_region_image(untrimmed, region)
                try:
                    old_region = source.get("region") if isinstance(source, dict) else item.get("contentRegion", region)
                    if tight_region == old_region:
                        continue
                    thumbnail_dir = THUMBNAILS_DIR / item_id / uuid.uuid4().hex
                    thumbnail_dir.mkdir(parents=True, exist_ok=False)
                    staged.append(thumbnail_dir)
                    variants = write_explorer_thumbnails(
                        cropped, thumbnail_dir, f"/scan-thumbnails/{item_id}/{thumbnail_dir.name}"
                    )
                finally:
                    cropped.close()
            variants_before = item.get("thumbnailVariants", [])
            paths = [
                entry.get("src")
                for entry in variants_before
                if isinstance(entry, dict)
            ] if isinstance(variants_before, list) else []
            paths.append(item.get("imagePath"))
            old_paths.append((item_id, paths))
            if isinstance(source, dict):
                if (not isinstance(source.get("widthInches"), (int, float)) or
                        not isinstance(source.get("heightInches"), (int, float))):
                    raise ProcessingError("A saved spread's physical dimensions are invalid.")
                item["source"] = {**source, "region": tight_region}
                item["widthInches"] = tight_region["width"] * source["widthInches"] / config["width"]
                item["heightInches"] = tight_region["height"] * source["heightInches"] / config["height"]
            else:
                item["contentRegion"] = tight_region
            item["thumbnailVariants"] = variants
            item["imagePath"] = variants[0]["src"]
            changed.append(item_id)
        if changed:
            write_json_atomically(ITEMS_PATH, items)
    except (OSError, ProcessingError):
        for directory in staged:
            shutil.rmtree(directory, ignore_errors=True)
        raise
    for item_id, paths in old_paths:
        remove_old_thumbnails(item_id, paths)
    return changed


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
    geometry: dict[str, object] = {}
    image = crop_transparent_scan(upload, source_dpi, geometry)
    rotation = metadata.get("rotation", 0)
    if isinstance(rotation, bool) or not isinstance(rotation, (int, float)) or not isfinite(rotation):
        image.close()
        raise ProcessingError("Enter a valid rotation in degrees.")
    if rotation % 360:
        rotated = image.rotate(-(rotation % 360), resample=Image.Resampling.BICUBIC, expand=True)
        image.close()
        try:
            image, bounds = trim_transparent_image(rotated)
            geometry["rotatedCrop"] = list(bounds)
        finally:
            rotated.close()
    preview_id = uuid.uuid4().hex
    preview_dir = get_preview_directory(preview_id)
    width, height = image.size
    level_width, level_height = get_level_dimensions(
        width, height, TILE_DPI_LEVELS[-1], source_dpi
    )
    public_dir = f"/onboarded-items/{preview_id}"

    try:
        preview_dir.mkdir(parents=True, exist_ok=False)
        PREVIEW_IMAGES[preview_id] = image
        spread_metadata = (
            {"topic": metadata["sourceTitle"], "brand": metadata["sourceBrand"], "date": metadata["sourceYear"],
             "description": "", "type": metadata["sourceType"]}
            if "spreads" in metadata else
            {key: value for key, value in metadata.items() if key not in ("sourceDpi", "rotation")}
        )
        item: dict[str, object] = {
            "id": preview_id,
            **spread_metadata,
            "imagePath": f"{public_dir}/thumbnail-1024.webp",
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
            "widthInches": width / source_dpi,
            "heightInches": height / source_dpi,
            "cropWidth": width,
            "cropHeight": height,
            "tileLevelCount": len(TILE_DPI_LEVELS),
            "sourceRotation": rotation % 360,
        }
        if geometry:
            item["sourceGeometry"] = geometry
        manifest: dict[str, object] = {"status": "cropped", "item": item, "sourceDpi": source_dpi}
        if "spreads" in metadata:
            manifest["spreads"] = [
                {"id": uuid.uuid4().hex, **{key: value for key, value in spread.items() if key != "sourceDpi"}}
                for spread in metadata["spreads"]
            ]
        write_json_atomically(preview_dir / "preview.json", manifest)
    except OSError:
        PREVIEW_IMAGES.pop(preview_id, None)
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


def create_map_preview(
    uploads: list[bytes], metadata: dict[str, object]
) -> dict[str, object]:
    if not uploads or len(uploads) != metadata["columns"] * metadata["rows"]:
        raise ProcessingError("The selected scan count must match the map grid.")
    if len(uploads) > MAX_MAP_SCANS or sum(map(len, uploads)) > MAX_MAP_UPLOAD_BYTES:
        raise ProcessingError("The map upload exceeds the allowed size.")

    orientation = str(metadata["orientation"])
    columns = int(metadata["columns"])
    rows = int(metadata["rows"])
    sheet_width, sheet_height = (
        (SHEET_INCHES[0] * SOURCE_DPI, SHEET_INCHES[1] * SOURCE_DPI)
        if orientation == "vertical"
        else (SHEET_INCHES[1] * SOURCE_DPI, SHEET_INCHES[0] * SOURCE_DPI)
    )
    preview_id = uuid.uuid4().hex
    preview_dir = get_preview_directory(preview_id)
    inputs_dir = preview_dir / "inputs"
    try:
        inputs_dir.mkdir(parents=True, exist_ok=False)
        scans: list[str] = []
        bounds: list[tuple[int, int, int, int]] = []
        for index, upload in enumerate(uploads):
            filename = f"scan-{index}.png"
            scan_path = inputs_dir / filename
            scan_path.write_bytes(upload)
            scans.append(filename)
            with load_map_sheet(scan_path, orientation) as sheet:
                bounds.append(find_solid_bounds(sheet))

        map_left = min(
            (index % columns) * sheet_width + box[0]
            for index, box in enumerate(bounds)
        )
        map_top = min(
            (index // columns) * sheet_height + box[1]
            for index, box in enumerate(bounds)
        )
        map_right = max(
            (index % columns) * sheet_width + box[2]
            for index, box in enumerate(bounds)
        )
        map_bottom = max(
            (index // columns) * sheet_height + box[3]
            for index, box in enumerate(bounds)
        )
        width, height = map_right - map_left, map_bottom - map_top
        if width * height > MAX_MAP_PIXELS:
            raise ProcessingError("This map is too large to process safely.")

        public_dir = f"/onboarded-items/{preview_id}"
        item: dict[str, object] = {
            "id": preview_id,
            "topic": metadata["topic"],
            "brand": metadata["brand"],
            "date": metadata["date"],
            "description": "",
            "type": "Map",
            "imagePath": f"{public_dir}/thumbnail-1024.webp",
            "tileConfig": {
                "width": width,
                "height": height,
                "tileWidth": TILE_SIZE[0],
                "tileHeight": TILE_SIZE[1],
                "tileOverlap": 0,
                "tilesUrl": f"{public_dir}/tiles/",
                "fileFormat": "webp",
                "minLevel": 0,
                "maxLevel": len(TILE_DPI_LEVELS) - 1,
            },
            "widthInches": width / SOURCE_DPI,
            "heightInches": height / SOURCE_DPI,
            "cropWidth": width,
            "cropHeight": height,
            "tileLevelCount": len(TILE_DPI_LEVELS),
        }
        manifest: dict[str, object] = {
            "status": "cropped",
            "item": item,
            "sourceDpi": SOURCE_DPI,
            "map": {
                "orientation": orientation,
                "columns": columns,
                "rows": rows,
                "sheetWidth": sheet_width,
                "sheetHeight": sheet_height,
                "bounds": [map_left, map_top, map_right, map_bottom],
                "scans": scans,
            },
        }
        write_json_atomically(preview_dir / "preview.json", manifest)
    except (OSError, ProcessingError):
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


def render_map_region(
    preview_dir: Path,
    map_layout: dict[str, object],
    scale: float,
    box: tuple[int, int, int, int],
) -> Image.Image:
    left, top, right, bottom = box
    canvas = Image.new("RGBA", (right - left, bottom - top), (0, 0, 0, 0))
    map_left, map_top, _, _ = map_layout["bounds"]
    columns = map_layout["columns"]
    sheet_width = map_layout["sheetWidth"]
    sheet_height = map_layout["sheetHeight"]
    orientation = map_layout["orientation"]
    scans = map_layout["scans"]

    for index, filename in enumerate(scans):
        column = index % columns
        row = index // columns
        cell_left = column * sheet_width
        cell_top = row * sheet_height
        cell_level_left = floor((cell_left - map_left) * scale)
        cell_level_top = floor((cell_top - map_top) * scale)
        cell_level_right = ceil((cell_left + sheet_width - map_left) * scale)
        cell_level_bottom = ceil((cell_top + sheet_height - map_top) * scale)
        part_left = max(left, cell_level_left)
        part_top = max(top, cell_level_top)
        part_right = min(right, cell_level_right)
        part_bottom = min(bottom, cell_level_bottom)
        if part_left >= part_right or part_top >= part_bottom:
            continue

        source_left = max(0, floor(part_left / scale + map_left - cell_left))
        source_top = max(0, floor(part_top / scale + map_top - cell_top))
        source_right = min(sheet_width, ceil(part_right / scale + map_left - cell_left))
        source_bottom = min(sheet_height, ceil(part_bottom / scale + map_top - cell_top))
        if source_left >= source_right or source_top >= source_bottom:
            continue

        with load_map_sheet(preview_dir / "inputs" / filename, orientation) as sheet:
            piece = sheet.crop((source_left, source_top, source_right, source_bottom))
        target_size = (part_right - part_left, part_bottom - part_top)
        if piece.size != target_size:
            resized = piece.resize(target_size, Image.Resampling.LANCZOS)
            piece.close()
            piece = resized
        canvas.alpha_composite(piece, (part_left - left, part_top - top))
        piece.close()
    return canvas


def write_map_tile_levels(
    preview_dir: Path, map_layout: dict[str, object], tile_dir: Path
) -> None:
    item = read_preview(preview_dir).get("item")
    if not isinstance(item, dict):
        raise ProcessingError("The map preview data is invalid.")
    width = item.get("cropWidth")
    height = item.get("cropHeight")
    if type(width) is not int or type(height) is not int or width < 1 or height < 1:
        raise ProcessingError("The map dimensions are invalid.")

    tile_width, tile_height = TILE_SIZE
    for level, dpi in enumerate(TILE_DPI_LEVELS):
        level_width, level_height = get_level_dimensions(width, height, dpi, SOURCE_DPI)
        level_dir = tile_dir / str(level)
        level_dir.mkdir(parents=True, exist_ok=True)
        columns = ceil(level_width / tile_width)
        rows = ceil(level_height / tile_height)
        scale = dpi / SOURCE_DPI
        for tile_y in range(rows):
            for tile_x in range(columns):
                left = tile_x * tile_width
                top = tile_y * tile_height
                right = min(level_width, left + tile_width)
                bottom = min(level_height, top + tile_height)
                tile = render_map_region(
                    preview_dir, map_layout, scale, (left, top, right, bottom)
                )
                try:
                    tile.save(
                        level_dir / f"{tile_x}_{tile_y}.webp",
                        format="WEBP",
                        quality=TILE_QUALITY,
                        method=6,
                    )
                finally:
                    tile.close()


def write_map_explorer_thumbnails(
    preview_dir: Path, map_layout: dict[str, object], directory: Path, public_dir: str
) -> list[dict[str, object]]:
    item = read_preview(preview_dir).get("item")
    if not isinstance(item, dict):
        raise ProcessingError("The map preview data is invalid.")
    width = item.get("cropWidth")
    height = item.get("cropHeight")
    if type(width) is not int or type(height) is not int or width < 1 or height < 1:
        raise ProcessingError("The map dimensions are invalid.")

    variants: list[dict[str, object]] = []
    previous_size: tuple[int, int] | None = None
    for max_side in THUMBNAIL_MAX_SIDES:
        scale = min(1, max_side / max(width, height))
        thumbnail_width = max(1, ceil(width * scale))
        thumbnail_height = max(1, ceil(height * scale))
        if (thumbnail_width, thumbnail_height) == previous_size:
            continue
        thumbnail = render_map_region(
            preview_dir, map_layout, scale, (0, 0, thumbnail_width, thumbnail_height)
        )
        filename = f"thumbnail-{max_side}.webp"
        try:
            thumbnail.save(
                directory / filename,
                format="WEBP",
                quality=TILE_QUALITY,
                method=6,
            )
        finally:
            thumbnail.close()
        variants.append({"src": f"{public_dir}/{filename}", "width": thumbnail_width})
        previous_size = (thumbnail_width, thumbnail_height)
    return variants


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

    map_layout = manifest.get("map")
    if isinstance(map_layout, dict):
        write_map_tile_levels(preview_dir, map_layout, tile_dir)
        item["thumbnailVariants"] = write_map_explorer_thumbnails(
            preview_dir, map_layout, preview_dir, f"/onboarded-items/{preview_id}"
        )
    else:
        image = PREVIEW_IMAGES.get(preview_id)
        if image is None:
            raise ProcessingError("The preview expired. Discard it and process the scan again.")
        write_tile_levels(image, tile_dir, source_dpi)
        item["thumbnailVariants"] = write_explorer_thumbnails(
            image, preview_dir, f"/onboarded-items/{preview_id}"
        )
    manifest["status"] = "ready"
    write_json_atomically(preview_dir / "preview.json", manifest)
    if "spreads" not in manifest and not isinstance(map_layout, dict):
        PREVIEW_IMAGES.pop(preview_id, None)

    return {"item": item}


def rotate_preview(preview_id: str, degrees: object) -> dict[str, object]:
    if (isinstance(degrees, bool) or not isinstance(degrees, (int, float)) or
            (isinstance(degrees, float) and not isfinite(degrees))):
        raise ProcessingError("Enter a valid rotation in degrees.")
    preview_dir = get_preview_directory(preview_id)
    manifest = read_preview(preview_dir)
    item = manifest.get("item")
    if (manifest.get("status") not in ("ready", "rotating") or
            not isinstance(item, dict) or not isinstance(item.get("tileConfig"), dict) or
            "spreads" not in manifest or "regions" in manifest or manifest.get("arena")):
        raise ProcessingError("This preview cannot be rotated.")
    image = PREVIEW_IMAGES.get(preview_id)
    if image is None:
        raise ProcessingError("The preview expired. Discard it and process the scan again.")
    source_dpi = manifest.get("sourceDpi")
    if type(source_dpi) is not int or source_dpi != SOURCE_DPI:
        raise ProcessingError("The preview DPI is invalid.")

    manifest["status"] = "rotating"
    write_json_atomically(preview_dir / "preview.json", manifest)
    staging = preview_dir / "rotation-staging"
    if staging.exists():
        shutil.rmtree(staging)
    staging.mkdir()
    with image.rotate(-(degrees % 360), resample=Image.Resampling.BICUBIC, expand=True) as rotated:
        trimmed, _ = trim_transparent_image(rotated)
        try:
            write_tile_levels(trimmed, staging / "tiles", source_dpi)
            variants = write_explorer_thumbnails(trimmed, staging, f"/onboarded-items/{preview_id}")
            width, height = trimmed.size
        finally:
            trimmed.close()

    tile_dir = preview_dir / "tiles"
    if tile_dir.exists():
        shutil.rmtree(tile_dir)
    (staging / "tiles").rename(tile_dir)
    for variant in variants:
        name = Path(str(variant["src"])).name
        (staging / name).replace(preview_dir / name)
    staging.rmdir()
    item["tileConfig"]["width"] = width
    item["tileConfig"]["height"] = height
    item["widthInches"] = width / source_dpi
    item["heightInches"] = height / source_dpi
    item["cropWidth"] = width
    item["cropHeight"] = height
    item["thumbnailVariants"] = variants
    item.pop("sourceGeometry", None)
    item.pop("sourceRotation", None)
    manifest["status"] = "ready"
    write_json_atomically(preview_dir / "preview.json", manifest)
    return {"item": item}


def region_corners(region: dict[str, float]) -> list[tuple[float, float]]:
    x, y, width, height = (region[key] for key in ("x", "y", "width", "height"))
    angle = radians(region.get("angle", 0))
    dx, dy = cos(angle), sin(angle)
    return [(x, y), (x + width * dx, y + width * dy),
            (x + width * dx - height * dy, y + width * dy + height * dx),
            (x - height * dy, y + height * dx)]


def validate_region(region: object, width: int, height: int) -> dict[str, float]:
    if not isinstance(region, dict) or set(region) not in (
            {"x", "y", "width", "height"}, {"x", "y", "width", "height", "angle"}):
        raise ProcessingError("A spread area is invalid.")
    if any(isinstance(value, bool) or not isinstance(value, (int, float)) or not isfinite(value)
           for value in region.values()) or region["width"] < 1 or region["height"] < 1:
        raise ProcessingError("A spread area is invalid.")
    if any(x < -1e-7 or y < -1e-7 or x > width + 1e-7 or y > height + 1e-7
           for x, y in region_corners(region)):
        raise ProcessingError("A spread area is outside the source.")
    return region


def crop_preview_region(preview_dir: Path, region: dict[str, float]) -> Image.Image:
    corners = region_corners(region)
    left = max(0, floor(min(point[0] for point in corners) + 1e-7))
    top = max(0, floor(min(point[1] for point in corners) + 1e-7))
    right = ceil(max(point[0] for point in corners) - 1e-7)
    bottom = ceil(max(point[1] for point in corners) - 1e-7)
    result = Image.new("RGBA", (right - left, bottom - top))
    tile_width, tile_height = TILE_SIZE
    for tile_y in range(top // tile_height, (bottom - 1) // tile_height + 1):
        for tile_x in range(left // tile_width, (right - 1) // tile_width + 1):
            tile_left, tile_top = tile_x * tile_width, tile_y * tile_height
            part_left, part_top = max(left, tile_left), max(top, tile_top)
            part_right, part_bottom = min(right, tile_left + tile_width), min(bottom, tile_top + tile_height)
            with Image.open(preview_dir / "tiles" / "1" / f"{tile_x}_{tile_y}.webp") as tile:
                part = tile.crop((part_left - tile_left, part_top - tile_top, part_right - tile_left, part_bottom - tile_top))
                result.paste(part, (part_left - left, part_top - top))
    output_width, output_height = max(1, round(region["width"])), max(1, round(region["height"]))
    angle = radians(region.get("angle", 0))
    dx, dy = cos(angle), sin(angle)
    scale_x, scale_y = region["width"] / output_width, region["height"] / output_height
    transformed = result.transform(
        (output_width, output_height), Image.Transform.AFFINE,
        (dx * scale_x, -dy * scale_y, region["x"] - left,
         dy * scale_x, dx * scale_y, region["y"] - top),
        resample=Image.Resampling.BICUBIC,
    )
    result.close()
    return transformed


class NoTileRedirects(HTTPRedirectHandler):
    def redirect_request(self, request, file_pointer, code, message, headers, new_url):
        return None


def crop_published_region(config: dict[str, object], region: dict[str, float]) -> Image.Image:
    urls = config.get("tileUrls")
    width, height = config.get("width"), config.get("height")
    if (not isinstance(urls, dict) or type(width) is not int or type(height) is not int or
            config.get("tileWidth") != TILE_SIZE[0] or config.get("tileHeight") != TILE_SIZE[1] or
            config.get("maxLevel") != 1):
        raise ProcessingError("This scan's source tiles are unavailable for editing.")
    corners = region_corners(region)
    left = max(0, floor(min(point[0] for point in corners) + 1e-7))
    top = max(0, floor(min(point[1] for point in corners) + 1e-7))
    right = ceil(max(point[0] for point in corners) - 1e-7)
    bottom = ceil(max(point[1] for point in corners) - 1e-7)
    opener = build_opener(NoTileRedirects())
    with tempfile.TemporaryDirectory(prefix="retrospreads-edit-") as directory:
        preview_dir = Path(directory)
        tile_dir = preview_dir / "tiles" / "1"
        tile_dir.mkdir(parents=True)
        for tile_y in range(top // TILE_SIZE[1], (bottom - 1) // TILE_SIZE[1] + 1):
            for tile_x in range(left // TILE_SIZE[0], (right - 1) // TILE_SIZE[0] + 1):
                url = urls.get(f"1/{tile_x}_{tile_y}")
                parsed = urlparse(url) if isinstance(url, str) else None
                if (not parsed or parsed.scheme != "https" or parsed.hostname != "d2w9rnfcy7mm78.cloudfront.net" or
                        parsed.port not in (None, 443) or parsed.username or parsed.password):
                    raise ProcessingError("This scan has an invalid source tile address.")
                error: Exception | None = None
                for attempt in range(3):
                    try:
                        with opener.open(Request(url, headers={"Origin": "http://127.0.0.1:5173"}), timeout=60) as response:
                            data = response.read(32 * 1024 * 1024 + 1)
                        if len(data) > 32 * 1024 * 1024:
                            raise ProcessingError("A source tile is too large to edit.")
                        with Image.open(BytesIO(data)) as tile:
                            expected = (min(TILE_SIZE[0], width - tile_x * TILE_SIZE[0]),
                                        min(TILE_SIZE[1], height - tile_y * TILE_SIZE[1]))
                            if tile.format != "WEBP" or tile.size != expected:
                                raise ProcessingError("A source tile is invalid.")
                            tile.verify()
                        (tile_dir / f"{tile_x}_{tile_y}.webp").write_bytes(data)
                        error = None
                        break
                    except (HTTPError, URLError, TimeoutError, OSError, UnidentifiedImageError) as retrieval_error:
                        error = retrieval_error
                        if attempt < 2:
                            time.sleep(attempt + 1)
                if error is not None:
                    raise ProcessingError("Could not retrieve the scan's source tiles for editing.") from error
        return crop_preview_region(preview_dir, region)


def verify_replacement_alignment(image: Image.Image, original: Image.Image) -> None:
    if image.size != original.size:
        raise ProcessingError("The replacement does not match the saved scan's dimensions.")
    if ImageChops.difference(image.getchannel("A"), original.getchannel("A")).getbbox():
        raise ProcessingError("The replacement's transparent edges do not match the saved scan.")
    if min(image.size) < 3:
        raise ProcessingError("The saved scan is too small to verify alignment.")
    background = Image.new("RGBA", image.size, (0, 0, 0, 255))
    new_gray = ImageOps.autocontrast(Image.alpha_composite(background, image.convert("RGBA")).convert("L"))
    old_gray = ImageOps.autocontrast(Image.alpha_composite(background, original.convert("RGBA")).convert("L"))
    box = (1, 1, image.width - 1, image.height - 1)
    sample = new_gray.crop(box)

    def difference(dx: int, dy: int) -> float:
        shifted = old_gray.crop((box[0] + dx, box[1] + dy, box[2] + dx, box[3] + dy))
        return ImageStat.Stat(ImageChops.difference(sample, shifted)).mean[0]

    score = difference(0, 0)
    nearby = min(difference(-1, 0), difference(1, 0), difference(0, -1), difference(0, 1))
    if nearby <= score * 1.03 + 0.005:
        raise ProcessingError("The replacement could not be confidently aligned with the saved scan.")


def crop_with_saved_geometry(upload: bytes, geometry: object, rotation: float) -> Image.Image:
    if not isinstance(geometry, dict):
        raise ProcessingError("The saved crop geometry is invalid.")

    def rectangle(value: object, size: tuple[int, int]) -> tuple[int, int, int, int]:
        if (not isinstance(value, list) or len(value) != 4 or
                any(type(part) is not int for part in value)):
            raise ProcessingError("The saved crop geometry is invalid.")
        left, top, right, bottom = value
        if left < 0 or top < 0 or right <= left or bottom <= top or right > size[0] or bottom > size[1]:
            raise ProcessingError("The saved crop geometry is invalid.")
        return left, top, right, bottom

    try:
        source = Image.open(BytesIO(upload))
    except UnidentifiedImageError as error:
        raise ProcessingError("Choose a valid PNG scan.") from error
    with source:
        if (source.format != "PNG" or list(source.size) != geometry.get("inputSize") or
                (source.mode not in ("RGBA", "LA") and "transparency" not in source.info)):
            raise ProcessingError("The replacement must be the same transparent PNG dimensions as the original.")
        sheet = source.crop(rectangle(geometry.get("sheet"), source.size)).convert("RGBA")
    try:
        image = sheet.crop(rectangle(geometry.get("crop"), sheet.size))
    finally:
        sheet.close()
    if rotation % 360:
        rotated = image.rotate(-(rotation % 360), resample=Image.Resampling.BICUBIC, expand=True)
        image.close()
        try:
            image = rotated.crop(rectangle(geometry.get("rotatedCrop"), rotated.size))
        finally:
            rotated.close()
    return image


def finish_replacement(job: Path, manifest: dict[str, object]) -> list[dict[str, object]]:
    entries, updated_ids = manifest.get("items"), manifest.get("updatedIds")
    if not isinstance(entries, list) or not isinstance(updated_ids, list):
        raise ProcessingError("The pending replacement is invalid.")
    cleanup_dir = OUTPUT_DIR / "replacement-cleanups"
    cleanup_dir.mkdir(parents=True, exist_ok=True)
    write_json_atomically(cleanup_dir / f"{manifest['id']}.json", {
        "sourceId": manifest["sourceId"], "channelId": manifest["channelId"],
        "oldUrls": manifest["oldUrls"], "newUrls": manifest["newUrls"],
    })
    for entry in manifest["oldThumbnails"]:
        remove_old_thumbnails(entry["id"], entry["paths"])
    shutil.rmtree(job)
    return [entry for entry in entries if entry.get("id") in updated_ids]


def cleanup_replaced_tiles() -> dict[str, int]:
    directory = OUTPUT_DIR / "replacement-cleanups"
    records = sorted(directory.glob("*.json")) if directory.exists() else []
    if not records:
        return {"pending": 0, "cleaned": 0}
    try:
        with build_opener(NoTileRedirects()).open(
            Request("https://mackledorf.github.io/Retrospreads/items.json"), timeout=30
        ) as response:
            data = response.read(16 * 1024 * 1024 + 1)
        if len(data) > 16 * 1024 * 1024:
            raise ProcessingError("The published archive is too large to verify cleanup.")
        public = json.loads(data)
    except (HTTPError, URLError, TimeoutError, OSError, json.JSONDecodeError) as error:
        raise ProcessingError("Could not check the published archive for old tile cleanup.") from error
    local = read_items()
    if not isinstance(public, list) or not all(isinstance(item, dict) for item in public):
        raise ProcessingError("The published archive is invalid; old tiles were not removed.")

    def tile_urls(items: list[dict[str, object]]) -> set[str]:
        urls = set()
        for item in items:
            config = item.get("tileConfig")
            if isinstance(config, dict):
                tiles = config.get("tileUrls")
                if tiles is not None:
                    if not isinstance(tiles, dict) or not all(isinstance(url, str) for url in tiles.values()):
                        raise ProcessingError("Archive tile addresses are invalid; old tiles were not removed.")
                    urls.update(tiles.values())
        return urls

    local_urls = tile_urls(local)
    public_urls = tile_urls(public)
    referenced = local_urls | public_urls
    token = arena.access_token()
    cleaned = 0
    for path in records:
        try:
            record = json.loads(path.read_text(encoding="utf-8"))
        except (OSError, json.JSONDecodeError) as error:
            raise ProcessingError("An old tile cleanup record could not be read.") from error
        if (not isinstance(record, dict) or not isinstance(record.get("sourceId"), str) or
                not re.fullmatch(r"[0-9a-f]{32}", record["sourceId"]) or
                type(record.get("channelId")) is not int or
                not isinstance(record.get("oldUrls"), list) or
                not all(isinstance(url, str) for url in record["oldUrls"]) or
                not isinstance(record.get("newUrls"), list) or
                not all(isinstance(url, str) for url in record["newUrls"])):
            raise ProcessingError("An old tile cleanup record is invalid.")
        old_urls = set(record["oldUrls"])
        new_urls = set(record["newUrls"])
        if not new_urls.issubset(local_urls & public_urls) or old_urls & referenced:
            continue
        try:
            arena.check_scan_channel(record["sourceId"], record["channelId"], token)
            page = 1
            connections = []
            while True:
                response = arena.request_json("GET", f"channels/{record['channelId']}/contents?per=100&page={page}", token)
                entries, meta = response.get("data"), response.get("meta")
                if not isinstance(entries, list) or not isinstance(meta, dict) or type(meta.get("has_more_pages")) is not bool:
                    raise ProcessingError("Could not verify old tiles in the Are.na channel.")
                for entry in entries:
                    if not isinstance(entry, dict):
                        raise ProcessingError("The Are.na channel contains invalid data.")
                    image = entry.get("image")
                    url = image.get("src") if isinstance(image, dict) else None
                    if url in old_urls:
                        asset, connection = entry.get("metadata"), entry.get("connection")
                        if (not isinstance(asset, dict) or not isinstance(asset.get("retrospreads_asset"), str) or
                                not asset["retrospreads_asset"].startswith("tiles/") or
                                not isinstance(connection, dict) or type(connection.get("id")) is not int):
                            raise ProcessingError("An old tile could not be safely identified in Are.na.")
                        connections.append(connection["id"])
                if not meta["has_more_pages"]:
                    break
                page += 1
            for connection_id in connections:
                arena.request_json("DELETE", f"connections/{connection_id}", token)
            path.unlink()
            cleaned += 1
        except arena.ArenaError as error:
            raise ProcessingError(f"Old tile cleanup is incomplete; retry Source mode. {error}") from error
    return {"pending": len(records) - cleaned, "cleaned": cleaned}


def replace_scan_source(upload: bytes, metadata: dict[str, object]) -> list[dict[str, object]]:
    source_id, rotation = metadata.get("id"), metadata.get("rotation")
    if not isinstance(source_id, str) or not re.fullmatch(r"[0-9a-f]{32}", source_id):
        raise ProcessingError("Select a saved scan or source.")
    if isinstance(rotation, bool) or not isinstance(rotation, (int, float)) or not isfinite(rotation):
        raise ProcessingError("Enter the original rotation.")

    items = read_items()
    siblings = [item for item in items if isinstance(item.get("source"), dict) and item["source"].get("id") == source_id]
    if not siblings:
        siblings = [item for item in items if item.get("id") == source_id and item.get("source") is None]
    if not siblings:
        raise ProcessingError("The selected scan or source could not be found.")
    first = siblings[0]
    config = first.get("tileConfig")
    channel_id = first.get("arenaChannelId")
    if (not isinstance(config, dict) or type(channel_id) is not int or
            any(item.get("tileConfig") != config or item.get("arenaChannelId") != channel_id for item in siblings)):
        raise ProcessingError("The saved source tiles are unavailable or inconsistent.")
    width, height = config.get("width"), config.get("height")
    if type(width) is not int or type(height) is not int or width <= 0 or height <= 0:
        raise ProcessingError("The saved source dimensions are invalid.")

    job = OUTPUT_DIR / f"replacement-{source_id}"
    manifest_path = job / "replacement.json"
    digest = hashlib.sha256(upload).hexdigest()
    raw_archive = ITEMS_PATH.read_bytes()
    archive_hash = hashlib.sha256(raw_archive).hexdigest()
    if manifest_path.exists():
        try:
            manifest = json.loads(manifest_path.read_text(encoding="utf-8"))
        except (OSError, json.JSONDecodeError) as error:
            raise ProcessingError("The pending replacement could not be read.") from error
        if (not isinstance(manifest, dict) or manifest.get("inputHash") != digest or
                manifest.get("rotation") != rotation % 360):
            raise ProcessingError("A replacement is already in progress. Retry with the same file and rotation.")
        if manifest.get("archiveHash") != archive_hash:
            if manifest.get("items") != json.loads(raw_archive):
                raise ProcessingError("The archive changed during replacement. Check the archive and Are.na.")
            return finish_replacement(job, manifest)
    else:
        source_data = first.get("source") if isinstance(first.get("source"), dict) else first
        saved_geometry = source_data.get("geometry") if source_data is not first else first.get("sourceGeometry")
        saved_rotation = source_data.get("rotation") if source_data is not first else first.get("sourceRotation")
        geometry: dict[str, object] = {}
        if saved_geometry is not None and saved_rotation == rotation % 360:
            image = crop_with_saved_geometry(upload, saved_geometry, rotation)
            geometry = saved_geometry
        else:
            image = crop_transparent_scan(upload, SOURCE_DPI, geometry)
        if rotation % 360 and not (saved_geometry is not None and saved_rotation == rotation % 360):
            rotated = image.rotate(-(rotation % 360), resample=Image.Resampling.BICUBIC, expand=True)
            image.close()
            try:
                image, bounds = trim_transparent_image(rotated)
                geometry["rotatedCrop"] = list(bounds)
            finally:
                rotated.close()
        try:
            if image.size != (width, height):
                raise ProcessingError("The replacement does not match the saved scan's dimensions or rotation.")
            with crop_published_region(config, {"x": 0, "y": 0, "width": width, "height": height}) as original:
                verify_replacement_alignment(image, original)
            OUTPUT_DIR.mkdir(parents=True, exist_ok=True)
            job.mkdir(exist_ok=False)
            write_tile_levels(image, job / "tiles", SOURCE_DPI)
            variants = write_explorer_thumbnails(image, job, f"/onboarded-items/replacement-{source_id}")
        except (OSError, ProcessingError, ValueError):
            if job.exists():
                shutil.rmtree(job)
            raise
        finally:
            image.close()
        manifest = {
            "inputHash": digest, "rotation": rotation % 360, "archiveHash": archive_hash,
            "variants": variants, "arena": {"channelId": channel_id, "connected": True},
            "oldUrls": list(config.get("tileUrls", {}).values()), "id": uuid.uuid4().hex,
            "sourceId": source_id, "channelId": channel_id, "geometry": geometry,
        }
        write_json_atomically(manifest_path, manifest)

    progress = manifest.get("arena")
    if not isinstance(progress, dict) or not isinstance(manifest.get("variants"), list):
        raise ProcessingError("The pending replacement is invalid.")
    try:
        arena.check_scan_channel(source_id, channel_id, arena.access_token())
        published = arena.publish_item(
            {"id": source_id, "topic": first.get("source", {}).get("title", first["topic"]) if isinstance(first.get("source"), dict) else first["topic"],
             "tileConfig": config, "thumbnailVariants": manifest["variants"]},
            job, progress, lambda: write_json_atomically(manifest_path, manifest),
        )
    except arena.ArenaError as error:
        raise ProcessingError(f"Replacement may be incomplete. Retry or check Are.na. {error}") from error
    new_config = published["tileConfig"]
    old_thumbnails = []
    updated = []
    for item in siblings:
        item_id = item.get("id")
        if not isinstance(item_id, str) or not re.fullmatch(r"[0-9a-f]{32}", item_id):
            raise ProcessingError("The saved item ID is invalid.")
        thumbnail_dir = THUMBNAILS_DIR / item_id / manifest["id"]
        thumbnail_dir.mkdir(parents=True, exist_ok=True)
        region = item.get("source", {}).get("region") if isinstance(item.get("source"), dict) else None
        if region is not None:
            validate_region(region, width, height)
            thumbnail = crop_preview_region(job, region)
        else:
            thumbnail = crop_preview_region(job, {"x": 0, "y": 0, "width": width, "height": height})
        try:
            variants = write_explorer_thumbnails(thumbnail, thumbnail_dir, f"/scan-thumbnails/{item_id}/{manifest['id']}")
        finally:
            thumbnail.close()
        old_thumbnails.append({"id": item_id, "paths": [item.get("imagePath"), *[v.get("src") for v in item.get("thumbnailVariants", []) if isinstance(v, dict)]]})
        replacement = {**item, "tileConfig": new_config, "imagePath": variants[0]["src"], "thumbnailVariants": variants}
        if isinstance(item.get("source"), dict):
            replacement["source"] = {**item["source"], "rotation": rotation % 360, "geometry": manifest["geometry"]}
        else:
            replacement["sourceRotation"] = rotation % 360
            replacement["sourceGeometry"] = manifest["geometry"]
        updated.append(replacement)
    by_id = {item["id"]: item for item in updated}
    new_items = [by_id.get(item.get("id"), item) for item in items]
    manifest["items"] = new_items
    manifest["updatedIds"] = list(by_id)
    manifest["oldThumbnails"] = old_thumbnails
    manifest["newUrls"] = list(new_config["tileUrls"].values())
    write_json_atomically(manifest_path, manifest)
    latest = ITEMS_PATH.read_bytes()
    if hashlib.sha256(latest).hexdigest() != manifest["archiveHash"] and json.loads(latest) != new_items:
        raise ProcessingError("The archive changed during replacement. Check the archive and Are.na.")
    if json.loads(latest) != new_items:
        write_json_atomically(ITEMS_PATH, new_items)
    return finish_replacement(job, manifest)


def save_source_preview(preview_id: str, regions: object) -> list[dict[str, object]]:
    preview_dir = get_preview_directory(preview_id)
    items = read_items()
    existing = [item for item in items if isinstance(item.get("source"), dict) and item["source"].get("id") == preview_id]
    if existing:
        if preview_dir.exists():
            shutil.rmtree(preview_dir)
        PREVIEW_IMAGES.pop(preview_id, None)
        return existing
    manifest = read_preview(preview_dir)
    source = manifest.get("item")
    spreads = manifest.get("spreads")
    if manifest.get("status") != "ready" or not isinstance(source, dict) or not isinstance(spreads, list) or not spreads:
        raise ProcessingError("Process the source before saving it.")
    config = source.get("tileConfig")
    if not isinstance(config, dict) or type(config.get("width")) is not int or type(config.get("height")) is not int:
        raise ProcessingError("The source dimensions are invalid.")
    if not isinstance(regions, list) or len(regions) != len(spreads):
        raise ProcessingError("Select an area for every spread.")
    for region in regions:
        validate_region(region, config["width"], config["height"])
    if "regions" in manifest and manifest["regions"] != regions:
        raise ProcessingError("The saved areas cannot be changed after publishing starts.")
    if "regions" not in manifest:
        manifest["regions"] = regions
        reserved = list(items)
        for spread in spreads:
            if not isinstance(spread, dict) or not isinstance(spread.get("topic"), str):
                raise ProcessingError("The spread details are invalid.")
            spread["slug"] = create_item_slug(spread["topic"], reserved)
            reserved.append(spread)
        write_json_atomically(preview_dir / "preview.json", manifest)
    progress = manifest.setdefault("arena", {})
    if not isinstance(progress, dict):
        raise ProcessingError("The saved Are.na progress is invalid.")
    try:
        published = arena.publish_item(source, preview_dir, progress, lambda: write_json_atomically(preview_dir / "preview.json", manifest))
    except arena.ArenaError as error:
        raise ProcessingError(str(error)) from error
    saved_items = []
    for spread, region in zip(spreads, regions):
        spread_id = spread["id"]
        if not isinstance(spread_id, str) or not re.fullmatch(r"[0-9a-f]{32}", spread_id):
            raise ProcessingError("The spread ID is invalid.")
        thumbnail_dir = THUMBNAILS_DIR / spread_id
        thumbnail_dir.mkdir(parents=True, exist_ok=True)
        with crop_preview_region(preview_dir, region) as untrimmed:
            cropped, tight_region = trim_region_image(untrimmed, region)
            try:
                variants = write_explorer_thumbnails(cropped, thumbnail_dir, f"/scan-thumbnails/{spread_id}")
            finally:
                cropped.close()
        saved_items.append({
            **spread,
            "date": source.get("date", ""),
            "imagePath": variants[0]["src"],
            "thumbnailVariants": variants,
            "tileConfig": published["tileConfig"],
            "arenaChannelId": published["arenaChannelId"],
            "widthInches": tight_region["width"] / SOURCE_DPI,
            "heightInches": tight_region["height"] / SOURCE_DPI,
            "source": {
                "id": preview_id, "title": source["topic"],
                "brand": source.get("brand", ""), "year": source.get("date", ""), "type": source.get("type", ""),
                "widthInches": source["widthInches"], "heightInches": source["heightInches"],
                **({"rotation": source["sourceRotation"]} if "sourceRotation" in source else {}),
                **({"geometry": source["sourceGeometry"]} if "sourceGeometry" in source else {}),
                "region": tight_region,
            },
        })
    items = read_items()
    if any(
        entry.get("slug") == spread["slug"] or entry.get("id") == spread["slug"] or
        spread["slug"] in entry.get("previousSlugs", [])
        for entry in items for spread in saved_items
    ):
        raise ProcessingError("A spread address was taken during saving. Check the incomplete Are.na source before discarding.")
    write_json_atomically(ITEMS_PATH, items + saved_items)
    shutil.rmtree(preview_dir)
    PREVIEW_IMAGES.pop(preview_id, None)
    return saved_items


def save_preview(preview_id: str) -> dict[str, object]:
    preview_dir = get_preview_directory(preview_id)
    items = read_items()
    existing_item = next((existing for existing in items if existing.get("id") == preview_id), None)
    if existing_item is not None:
        try:
            if preview_dir.exists():
                shutil.rmtree(preview_dir)
        except OSError as error:
            raise ProcessingError("The scan was saved, but its local preview could not be removed. Retry Save.") from error
        return existing_item

    manifest = read_preview(preview_dir)
    item = manifest.get("item")
    if manifest.get("status") != "ready" or not isinstance(item, dict):
        raise ProcessingError("Process the scan before saving it.")

    topic = item.get("topic")
    if not isinstance(topic, str) or not topic.strip():
        raise ProcessingError("The preview topic is invalid.")
    if "slug" not in item:
        item["slug"] = create_item_slug(topic, items)
        write_json_atomically(preview_dir / "preview.json", manifest)
    elif any(existing.get("slug") == item["slug"] or existing.get("id") == item["slug"] for existing in items):
        raise ProcessingError("The scan address is already in use. Discard this preview and process it again.")
    progress = manifest.setdefault("arena", {})
    if not isinstance(progress, dict):
        raise ProcessingError("The saved Are.na progress is invalid.")
    try:
        saved = arena.publish_item(
            item,
            preview_dir,
            progress,
            lambda: write_json_atomically(preview_dir / "preview.json", manifest),
        )
    except arena.ArenaError as error:
        raise ProcessingError(str(error)) from error
    variants = saved.get("thumbnailVariants")
    if not isinstance(variants, list) or not variants:
        raise ProcessingError("The preview thumbnails are invalid.")
    thumbnail_dir = THUMBNAILS_DIR / preview_id
    try:
        thumbnail_dir.mkdir(parents=True, exist_ok=True)
        local_variants = []
        for variant in variants:
            if not isinstance(variant, dict) or not isinstance(variant.get("src"), str):
                raise ProcessingError("The preview thumbnails are invalid.")
            name = Path(variant["src"]).name
            if not re.fullmatch(r"thumbnail-(1024|3072)\.webp", name):
                raise ProcessingError("The preview thumbnails are invalid.")
            shutil.copyfile(preview_dir / name, thumbnail_dir / name)
            local_variants.append({**variant, "src": f"/scan-thumbnails/{preview_id}/{name}"})
    except OSError as error:
        raise ProcessingError("The gallery thumbnails could not be saved.") from error
    saved["thumbnailVariants"] = local_variants
    saved["imagePath"] = local_variants[0]["src"]
    items = read_items()
    existing_item = next((existing for existing in items if existing.get("id") == preview_id), None)
    if existing_item is not None:
        return existing_item
    if any(existing.get("slug") == saved["slug"] or existing.get("id") == saved["slug"] for existing in items):
        raise ProcessingError("The scan address was taken during saving. Check the incomplete Are.na scan channel before discarding.")
    items.append(saved)
    try:
        write_json_atomically(ITEMS_PATH, items)
    except OSError as error:
        raise ProcessingError("The item could not be saved.") from error
    try:
        shutil.rmtree(preview_dir)
    except OSError as error:
        raise ProcessingError("The scan was saved, but its local preview could not be removed. Retry Save.") from error
    return saved


def delete_item(item_id: str) -> None:
    preview_dir = get_preview_directory(item_id)
    items = read_items()
    item = next((entry for entry in items if entry.get("id") == item_id), None)
    journal_path = OUTPUT_DIR / f"delete-{item_id}.json"
    if item is None:
        if journal_path.exists():
            try:
                journal = json.loads(journal_path.read_text(encoding="utf-8"))
                if isinstance(journal, dict) and journal.get("itemId") == item_id:
                    thumbnail_dir = THUMBNAILS_DIR / item_id
                    if thumbnail_dir.exists():
                        shutil.rmtree(thumbnail_dir)
                    journal_path.unlink()
                    return
            except (OSError, json.JSONDecodeError) as error:
                raise ProcessingError("Deletion could not be completed. Retry to finish removing the scan.") from error
        raise ProcessingError("The scan could not be found.")
    source = item.get("source")
    source_id = source.get("id") if isinstance(source, dict) else item_id
    if not isinstance(source_id, str) or not re.fullmatch(r"[0-9a-f]{32}", source_id):
        raise ProcessingError("The scan source is invalid.")
    try:
        siblings = [entry for entry in items if entry.get("id") != item_id and
                    isinstance(entry.get("source"), dict) and entry["source"].get("id") == source_id]
        if siblings:
            OUTPUT_DIR.mkdir(parents=True, exist_ok=True)
            write_json_atomically(journal_path, {"itemId": item_id, "shared": True})
            thumbnail_dir = THUMBNAILS_DIR / item_id
            if thumbnail_dir.exists():
                shutil.rmtree(thumbnail_dir)
            write_json_atomically(ITEMS_PATH, [entry for entry in items if entry.get("id") != item_id])
            journal_path.unlink()
            return
        if journal_path.exists():
            saved_journal = json.loads(journal_path.read_text(encoding="utf-8"))
            if isinstance(saved_journal, dict) and saved_journal == {"itemId": item_id, "shared": True}:
                journal_path.unlink()
        token = arena.access_token()
        if journal_path.exists():
            journal = json.loads(journal_path.read_text(encoding="utf-8"))
            if not isinstance(journal, dict) or journal.get("itemId") != item_id or type(journal.get("channelId")) is not int:
                raise ProcessingError("The saved deletion progress is invalid.")
            channel_id = journal["channelId"]
            try:
                arena.check_scan_channel(source_id, channel_id, token)
            except arena.ArenaError as error:
                if error.status != 404:
                    raise
            else:
                arena.request_json("DELETE", f"channels/{channel_id}", token)
        else:
            channel_id = item.get("arenaChannelId")
            if channel_id is None:
                channel_id = arena.find_scan_channel(source_id, token)
            if type(channel_id) is not int:
                raise ProcessingError("The saved Are.na channel is invalid.")
            arena.check_scan_channel(source_id, channel_id, token)
            OUTPUT_DIR.mkdir(parents=True, exist_ok=True)
            write_json_atomically(journal_path, {"itemId": item_id, "channelId": channel_id})
            arena.request_json("DELETE", f"channels/{channel_id}", token)

        thumbnail_dir = THUMBNAILS_DIR / item_id
        if thumbnail_dir.exists():
            shutil.rmtree(thumbnail_dir)
        if preview_dir.exists():
            shutil.rmtree(preview_dir)
        items = read_items()
        write_json_atomically(ITEMS_PATH, [entry for entry in items if entry.get("id") != item_id])
        journal_path.unlink()
    except arena.ArenaError as error:
        raise ProcessingError(
            f"{error} Deletion may be incomplete; retry to check the scan's channel."
        ) from error
    except (OSError, json.JSONDecodeError) as error:
        raise ProcessingError("Deletion could not be completed. Retry to finish removing the scan.") from error


class OnboarderHandler(BaseHTTPRequestHandler):
    def has_local_origin(self) -> bool:
        origin = urlparse(self.headers.get("Origin", ""))
        return origin.scheme == "http" and origin.hostname in ("localhost", "127.0.0.1")

    def send_json(self, status: int, value: object) -> None:
        body = json.dumps(value, ensure_ascii=False).encode("utf-8")
        self.send_response(status)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def do_GET(self) -> None:
        if urlparse(self.path).path == "/api/health":
            self.send_json(200, {"status": "ready", "version": 17})
            return
        self.send_json(404, {"error": "Endpoint not found."})

    def do_POST(self) -> None:
        if not self.has_local_origin():
            self.send_json(403, {"error": "Only the local upload page can use the image processor."})
            return
        path = urlparse(self.path).path
        try:
            if path == "/api/items/replace-source":
                upload, metadata = read_multipart_request(self, replacement=True)
                self.send_json(200, {"items": replace_scan_source(upload, metadata)})
                return

            if path == "/api/replacement-cleanups":
                self.send_json(200, cleanup_replaced_tiles())
                return

            if path == "/api/items/edit":
                length = int(self.headers.get("Content-Length", "0"))
                if length <= 0 or length > 1_000_000:
                    raise ProcessingError("The scan changes are invalid.")
                try:
                    body = self.rfile.read(length)
                    if len(body) != length:
                        raise ProcessingError("The scan changes did not finish transferring.")
                    changes = json.loads(body)
                except (json.JSONDecodeError, UnicodeDecodeError) as error:
                    raise ProcessingError("The scan changes are invalid.") from error
                self.send_json(200, {"items": edit_items(changes)})
                return

            if path == "/api/previews/crop":
                upload, metadata = read_multipart_request(self)
                self.send_json(201, create_preview(upload, metadata))
                return

            if path == "/api/previews/map":
                uploads, metadata = read_map_multipart_request(self)
                self.send_json(201, create_map_preview(uploads, metadata))
                return

            match = re.fullmatch(r"/api/previews/([0-9a-f]{32})/tiles", path)
            if match:
                self.send_json(200, create_preview_tiles(match.group(1)))
                return

            match = re.fullmatch(r"/api/previews/([0-9a-f]{32})/rotate", path)
            if match:
                length = int(self.headers.get("Content-Length", "0"))
                if length <= 0 or length > 1000:
                    raise ProcessingError("The rotation is invalid.")
                try:
                    body = self.rfile.read(length)
                    if len(body) != length:
                        raise ProcessingError("The rotation did not finish transferring.")
                    payload = json.loads(body)
                except (json.JSONDecodeError, UnicodeDecodeError) as error:
                    raise ProcessingError("The rotation is invalid.") from error
                if not isinstance(payload, dict):
                    raise ProcessingError("The rotation is invalid.")
                self.send_json(200, rotate_preview(match.group(1), payload.get("degrees")))
                return

            match = re.fullmatch(r"/api/previews/([0-9a-f]{32})/save", path)
            if match:
                item = save_preview(match.group(1))
                self.send_json(200, {"saved": True, "item": item})
                return

            match = re.fullmatch(r"/api/previews/([0-9a-f]{32})/save-source", path)
            if match:
                length = int(self.headers.get("Content-Length", "0"))
                if length <= 0 or length > 1_000_000:
                    raise ProcessingError("The spread areas are invalid.")
                try:
                    body = self.rfile.read(length)
                    if len(body) != length:
                        raise ProcessingError("The spread areas did not finish transferring.")
                    payload = json.loads(body)
                except (json.JSONDecodeError, UnicodeDecodeError) as error:
                    raise ProcessingError("The spread areas are invalid.") from error
                if not isinstance(payload, dict):
                    raise ProcessingError("The spread areas are invalid.")
                self.send_json(200, {"saved": True, "items": save_source_preview(match.group(1), payload.get("regions"))})
                return

            self.send_json(404, {"error": "Endpoint not found."})
        except ProcessingError as error:
            self.send_json(400, {"error": str(error)})
        except (OSError, ValueError, UnidentifiedImageError) as error:
            LOGGER.exception("Onboarder processing failed.")
            self.send_json(500, {"error": f"Processing failed: {error}"})

    def do_DELETE(self) -> None:
        if not self.has_local_origin():
            self.send_json(403, {"error": "Only the local upload page can use the image processor."})
            return
        url = urlparse(self.path)
        path = url.path
        item_match = re.fullmatch(r"/api/items/([0-9a-f]{32})", path)
        if item_match:
            try:
                delete_item(item_match.group(1))
                self.send_json(200, {"deleted": True})
            except ProcessingError as error:
                self.send_json(400, {"error": str(error)})
            return
        match = re.fullmatch(r"/api/previews/([0-9a-f]{32})", path)
        if not match:
            self.send_json(404, {"error": "Preview not found."})
            return

        preview_id = match.group(1)
        try:
            if any(item.get("id") == preview_id or
                   (isinstance(item.get("source"), dict) and item["source"].get("id") == preview_id)
                   for item in read_items()):
                self.send_json(409, {"error": "A saved item cannot be discarded."})
                return
            preview_dir = get_preview_directory(preview_id)
            if not preview_dir.is_dir():
                raise ProcessingError("The preview could not be found.")
            manifest = read_preview(preview_dir)
            if manifest.get("arena") and parse_qs(url.query).get("arena_cleanup_confirmed") != ["1"]:
                self.send_json(409, {
                    "error": "Check the local archive and remove any incomplete source channel on Are.na before discarding.",
                    "code": "arena_cleanup_required",
                })
                return
            PREVIEW_IMAGES.pop(preview_id, None)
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
