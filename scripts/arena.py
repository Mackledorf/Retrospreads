"""Publish locally processed scan assets to Are.na."""

from __future__ import annotations

import hashlib
import json
import os
import time
from pathlib import Path
from typing import Callable
from urllib.error import HTTPError, URLError
from urllib.request import Request, urlopen


ROOT_DIR = Path(__file__).resolve().parents[1]
PARENT_CHANNEL = "retrospreads"
API_URL = "https://api.are.na/v3/"
USER_AGENT = "Retrospreads/1.0 (+https://github.com/Mackledorf/Retrospreads)"
class ArenaError(Exception):
    def __init__(self, message: str, status: int | None = None):
        super().__init__(message)
        self.status = status


def access_token() -> str:
    token = os.environ.get("ARENA_ACCESS_TOKEN", "").strip()
    if not token:
        try:
            lines = (ROOT_DIR / ".env.local").read_text(encoding="utf-8").splitlines()
        except OSError as error:
            raise ArenaError("Add your Are.na access token to .env.local.") from error
        token = next(
            (line.split("=", 1)[1].strip().strip('"').strip("'")
             for line in lines if line.startswith("ARENA_ACCESS_TOKEN=")),
            "",
        )
    if not token:
        raise ArenaError("Add your Are.na access token to .env.local.")
    return token


def request_json(method: str, path: str, token: str, value: object = None) -> dict:
    headers = {"Authorization": f"Bearer {token}", "User-Agent": USER_AGENT}
    data = None
    if value is not None:
        data = json.dumps(value, ensure_ascii=False).encode("utf-8")
        headers["Content-Type"] = "application/json"
    request = Request(API_URL + path, data=data, headers=headers, method=method)
    try:
        with urlopen(request, timeout=60) as response:
            body = response.read()
            result = {} if method == "DELETE" and not body else json.loads(body)
    except HTTPError as error:
        if error.code == 429:
            raise ArenaError("Are.na's request limit was reached. Wait before retrying.") from error
        raise ArenaError(f"Are.na returned HTTP {error.code} during {method}.", error.code) from error
    except (URLError, TimeoutError, OSError, json.JSONDecodeError) as error:
        raise ArenaError(f"Could not complete the Are.na {method} request.") from error
    if not isinstance(result, dict):
        raise ArenaError("Are.na returned an invalid response.")
    return result


def upload_file(token: str, path: Path) -> str:
    presigned = request_json("POST", "uploads/presign", token, {
        "files": [{"filename": path.name, "content_type": "image/webp"}],
    })
    files = presigned.get("files")
    if not isinstance(files, list) or len(files) != 1 or not isinstance(files[0], dict):
        raise ArenaError("Are.na returned invalid upload details.")
    upload = files[0]
    url, key, content_type = upload.get("upload_url"), upload.get("key"), upload.get("content_type")
    if not all(isinstance(value, str) and value for value in (url, key, content_type)):
        raise ArenaError("Are.na returned invalid upload details.")
    try:
        data = path.read_bytes()
        request = Request(url, data=data, headers={"Content-Type": content_type}, method="PUT")
        with urlopen(request, timeout=120):
            pass
    except (HTTPError, URLError, TimeoutError, OSError) as error:
        raise ArenaError(f"Could not upload {path.name} to Are.na.") from error
    return "https://s3.amazonaws.com/arena_images-temp/" + key


def create_once(path: str, token: str, value: object) -> dict:
    try:
        return request_json("POST", path, token, value)
    except ArenaError as error:
        raise ArenaError(
            f"{error} Check your local archive and the incomplete Are.na scan channel "
            "before discarding this preview."
        ) from error


def wait_for_image(token: str, block_id: int, path: Path) -> str:
    for _ in range(60):
        block = request_json("GET", f"blocks/{block_id}", token)
        if block.get("state") == "failed":
            raise ArenaError(f"Are.na could not process {path.name}.")
        if block.get("state") == "available":
            image = block.get("image")
            url = image.get("src") if isinstance(image, dict) else None
            if block.get("type") != "Image" or not isinstance(url, str) or not url.startswith("https://"):
                raise ArenaError(f"Are.na returned invalid image data for {path.name}.")
            try:
                with urlopen(Request(url, headers={"Origin": "http://127.0.0.1:5173"}), timeout=60) as response:
                    remote = response.read()
                    cors = response.headers.get("Access-Control-Allow-Origin")
                local = path.read_bytes()
            except (HTTPError, URLError, TimeoutError, OSError) as error:
                raise ArenaError(f"Could not verify {path.name} on Are.na.") from error
            if hashlib.sha256(remote).digest() != hashlib.sha256(local).digest():
                raise ArenaError(f"Are.na changed the contents of {path.name}.")
            if cors != "*":
                raise ArenaError(f"Are.na did not permit public viewer access to {path.name}.")
            return url
        time.sleep(2)
    raise ArenaError(f"Are.na is still processing {path.name}. Try saving again.")


def publish_item(
    item: dict[str, object],
    directory: Path,
    progress: dict[str, object],
    save_progress: Callable[[], None],
) -> dict[str, object]:
    if progress.get("pending"):
        raise ArenaError(
            "The previous Are.na request may have completed. Check and remove the "
            "incomplete scan channel on Are.na, then discard this preview and process it again."
        )

    variants = item.get("thumbnailVariants")
    config = item.get("tileConfig")
    if not isinstance(variants, list) or not variants or not isinstance(config, dict):
        raise ArenaError("The preview images are incomplete.")
    if any(not isinstance(variant, dict) or not isinstance(variant.get("src"), str) for variant in variants):
        raise ArenaError("The preview thumbnails are invalid.")
    dimensions = [config.get(key) for key in ("width", "height", "tileWidth", "tileHeight")]
    if any(type(value) is not int or value <= 0 for value in dimensions):
        raise ArenaError("The preview tile dimensions are invalid.")
    if config.get("minLevel") != 0 or config.get("maxLevel") != 1:
        raise ArenaError("The preview tile levels are invalid.")
    width, height, tile_width, tile_height = dimensions
    expected_tiles = set()
    for level in (0, 1):
        divisor = 2 if level == 0 else 1
        level_width = (width + divisor - 1) // divisor
        level_height = (height + divisor - 1) // divisor
        for x in range((level_width + tile_width - 1) // tile_width):
            for y in range((level_height + tile_height - 1) // tile_height):
                expected_tiles.add(f"{level}/{x}_{y}.webp")
    actual_tiles = {
        path.relative_to(directory / "tiles").as_posix()
        for path in (directory / "tiles").glob("*/*.webp")
    }
    if expected_tiles != actual_tiles:
        raise ArenaError("The preview tiles are incomplete.")
    paths = [directory / "tiles" / name for name in sorted(expected_tiles)]
    thumbnails = [directory / Path(variant["src"]).name for variant in variants]
    if any(not path.is_file() for path in paths + thumbnails):
        raise ArenaError("The preview images are incomplete.")

    token = access_token()
    channel_id = progress.get("channelId")
    if channel_id is None:
        progress["pending"] = "channel"
        save_progress()
        channel = create_once("channels", token, {
            "title": item["topic"],
            "visibility": "closed",
            "metadata": {"retrospreads_id": item["id"]},
        })
        channel_id = channel.get("id")
        if type(channel_id) is not int:
            raise ArenaError("Are.na returned an invalid channel. Check Are.na before retrying.")
        progress["channelId"] = channel_id
        progress.pop("pending")
        save_progress()
    if type(channel_id) is not int:
        raise ArenaError("The saved Are.na channel is invalid.")

    assets = progress.setdefault("assets", {})
    if not isinstance(assets, dict):
        raise ArenaError("The saved Are.na progress is invalid.")

    for path in paths:
        relative = path.relative_to(directory).as_posix()
        asset = assets.setdefault(relative, {})
        if not isinstance(asset, dict):
            raise ArenaError("The saved Are.na progress is invalid.")
        block_id = asset.get("blockId")
        if block_id is None:
            temporary_url = upload_file(token, path)
            progress["pending"] = relative
            save_progress()
            block = create_once("blocks", token, {
                "value": temporary_url,
                "title": relative,
                "channels": [{"id": channel_id}],
                "metadata": {"retrospreads_asset": relative},
                "silent": True,
            })
            block_id = block.get("id")
            if type(block_id) is not int:
                raise ArenaError("Are.na returned an invalid block. Check Are.na before retrying.")
            asset["blockId"] = block_id
            progress.pop("pending")
            save_progress()
        if type(block_id) is not int:
            raise ArenaError("The saved Are.na image is invalid.")
        if not isinstance(asset.get("url"), str):
            asset["url"] = wait_for_image(token, block_id, path)
            save_progress()

    saved = dict(item)
    saved.pop("archiveSourcePath", None)
    saved["arenaChannelId"] = channel_id
    saved["tileConfig"] = {
        **config,
        "tilesUrl": "",
        "tileUrls": {
            relative.removeprefix("tiles/").removesuffix(".webp"): asset["url"]
            for relative, asset in assets.items() if relative.startswith("tiles/")
        },
    }
    if not progress.get("connected"):
        progress["pending"] = "parent connection"
        save_progress()
        create_once("connections", token, {
            "connectable_id": channel_id,
            "connectable_type": "Channel",
            "channels": [{"id": PARENT_CHANNEL}],
            "silent": True,
        })
        progress["connected"] = True
        progress.pop("pending")
        save_progress()
    return saved


def find_scan_channel(item_id: str, token: str) -> int:
    page = 1
    matches = []
    while True:
        result = request_json("GET", f"channels/{PARENT_CHANNEL}/contents?per=100&page={page}", token)
        entries, meta = result.get("data"), result.get("meta")
        if not isinstance(entries, list) or not isinstance(meta, dict) or type(meta.get("has_more_pages")) is not bool:
            raise ArenaError("Are.na returned an invalid channel list.")
        for entry in entries:
            if not isinstance(entry, dict):
                raise ArenaError("Are.na returned an invalid channel list.")
            metadata = entry.get("metadata")
            if entry.get("type") == "Channel" and isinstance(metadata, dict) and metadata.get("retrospreads_id") == item_id:
                channel_id = entry.get("id")
                if type(channel_id) is not int:
                    raise ArenaError("Are.na returned an invalid scan channel.")
                matches.append(channel_id)
        if not meta["has_more_pages"]:
            break
        page += 1
    if len(matches) != 1:
        raise ArenaError("Could not uniquely identify this scan's Are.na channel.")
    return matches[0]


def check_scan_channel(item_id: str, channel_id: int, token: str) -> None:
    channel = request_json("GET", f"channels/{channel_id}", token)
    metadata = channel.get("metadata")
    if not isinstance(metadata, dict) or metadata.get("retrospreads_id") != item_id:
        raise ArenaError("The Are.na channel does not match this scan.")
