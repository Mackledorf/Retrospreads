"""Generate a high-resolution sample scan and its Deep Zoom Image tiles."""

from __future__ import annotations

from math import ceil, log2
from pathlib import Path

from PIL import Image, ImageDraw


WIDTH = 6600
HEIGHT = 10200
TILE_SIZE = 512
OVERLAP = 1
OUTPUT_DIR = Path(__file__).resolve().parents[1] / "public" / "images" / "viewer-test"
SOURCE_PATH = OUTPUT_DIR / "test-scan.png"
TILE_DIR = OUTPUT_DIR / "test-scan_files"
DZI_PATH = OUTPUT_DIR / "test-scan.dzi"

PALETTE = ("#d5c6a9", "#93a093", "#b9805d", "#ded9cb", "#78796f")


def create_test_scan() -> Image.Image:
    image = Image.new("RGB", (WIDTH, HEIGHT), "#f2eee5")
    draw = ImageDraw.Draw(image)
    draw.rectangle((180, 180, WIDTH - 180, HEIGHT - 180), outline="#4e4b45", width=18)

    columns = 4
    rows = 7
    cell_width = (WIDTH - 720) // columns
    cell_height = (HEIGHT - 900) // rows

    for row in range(rows):
        for column in range(columns):
            left = 360 + column * cell_width
            top = 450 + row * cell_height
            right = min(left + cell_width - 70, WIDTH - 360)
            bottom = min(top + cell_height - 70, HEIGHT - 450)
            color = PALETTE[(row * columns + column) % len(PALETTE)]
            inset = 90 + ((row + column) % 3) * 55

            draw.rectangle(
                (left + inset, top + inset, right - inset, bottom - inset),
                fill=color,
            )
            draw.ellipse(
                (
                    left + cell_width // 3,
                    top + cell_height // 3,
                    left + cell_width * 2 // 3,
                    top + cell_height * 2 // 3,
                ),
                outline="#393832",
                width=18,
            )

            spacing = 42 + (row % 3) * 12
            for offset in range(0, cell_width // 2, spacing):
                start_x = left + inset + offset
                draw.line(
                    (start_x, top + inset, start_x + cell_height // 3, bottom - inset),
                    fill="#393832",
                    width=5,
                )

    return image


def write_deep_zoom_tiles(image: Image.Image) -> int:
    width, height = image.size
    max_level = ceil(log2(max(width, height)))
    tile_count = 0

    for level in range(max_level + 1):
        scale = 2 ** (level - max_level)
        level_width = max(1, ceil(width * scale))
        level_height = max(1, ceil(height * scale))
        level_image = (
            image
            if level == max_level
            else image.resize((level_width, level_height), Image.Resampling.LANCZOS)
        )
        level_dir = TILE_DIR / str(level)
        level_dir.mkdir(parents=True, exist_ok=True)

        for tile_y, top in enumerate(range(0, level_height, TILE_SIZE)):
            for tile_x, left in enumerate(range(0, level_width, TILE_SIZE)):
                crop_left = max(0, left - (OVERLAP if tile_x > 0 else 0))
                crop_top = max(0, top - (OVERLAP if tile_y > 0 else 0))
                crop_right = min(
                    level_width,
                    left + TILE_SIZE + (OVERLAP if left + TILE_SIZE < level_width else 0),
                )
                crop_bottom = min(
                    level_height,
                    top + TILE_SIZE + (OVERLAP if top + TILE_SIZE < level_height else 0),
                )
                tile = level_image.crop((crop_left, crop_top, crop_right, crop_bottom))
                tile.save(
                    level_dir / f"{tile_x}_{tile_y}.jpg",
                    format="JPEG",
                    quality=90,
                    optimize=True,
                )
                tile_count += 1

    DZI_PATH.write_text(
        '<?xml version="1.0" encoding="UTF-8"?>\n'
        '<Image TileSize="512" Overlap="1" Format="jpg" '
        'xmlns="http://schemas.microsoft.com/deepzoom/2008">\n'
        f'  <Size Width="{width}" Height="{height}"/>\n'
        "</Image>\n",
        encoding="utf-8",
    )
    return tile_count


def main() -> None:
    OUTPUT_DIR.mkdir(parents=True, exist_ok=True)
    image = create_test_scan()
    image.save(SOURCE_PATH, format="PNG", dpi=(600, 600), optimize=True)
    tile_count = write_deep_zoom_tiles(image)
    print(f"Created {SOURCE_PATH} ({WIDTH} x {HEIGHT}).")
    print(f"Created {DZI_PATH} and {tile_count} tiles in {TILE_DIR}.")


if __name__ == "__main__":
    main()
