# Functionality

## Site structure
Three main areas: Explorer (browse and search), Viewer (view one item), Onboarder (add items). Each section below has a status. The About page from the scaffold stays as it is.

## Explorer
Status: built. Route: `/`.
Purpose: browse and search the whole archive.

### Views
- Two views, switchable by a control: gallery (grid of images) and list (one row per item).
- The chosen view stays when the user searches or scrolls.

### Gallery view
- The user chooses 1, 2, 3 or 4 columns with a control.
- Images keep their proportions. The column count changes how large they look.

### List view
- The user changes the row size (small, medium, large) with a control.
- Larger sizes make the text in each row bigger.

### Search
- One search bar matches items by their tags, including partial matches (for example "fam" matches "family").
- Results update the current view. An empty search shows everything.

### Scrolling
- No pages and no "items per page". More items load automatically as the user nears the bottom.
- Items come from `public/items.json` and load in batches. Saved Onboarder items are added to this archive data.

### Settings memory
- The site remembers the chosen view, column count and row size between visits.

### Tags
- Every item has zero or more tags (plain text labels).
- Explorer only reads and searches tags. Adding and editing tags belongs to the Onboarder.

## Viewer
Status: built. Route: `/items/:id` (replaces the old Item detail page). An unknown id shows the not-found state.
Purpose: view one scanned item.

### Layout
- The scan is the focus. It is centered in a large viewing area that takes most of the page.
- Title, date, description and tags are secondary: small, placed beside or below the viewing area, and never competing with the scan.
- A way back to the Explorer, which keeps the user's previous search, view and scroll position.

### Fit and zoom
- Zoom percentages are relative to true physical size. 100% means one inch of the work is 96 screen pixels.
- Each work opens at the smaller of "fit entirely inside the viewing area" and 100%. A large scan opens fitted. A small work opens at true size, centered, and is never enlarged to fill the box.
- Maximum zoom is 200% for every work. Minimum zoom is the opening zoom.
- Zoom with the scroll wheel or pinch, plus plus/minus buttons. Drag to move around when zoomed in. A "reset" button returns to the opening zoom.
- The work is never cropped or stretched.

### Image detail and loading (tiling)
- Each work is stored at two detail levels cut into tiles: 150 DPI and 300 DPI. 300 DPI is the sharpest level.
- All works use the same tile size: 2550 x 1650 pixels (one setting in one place, so it can be changed). A level's grid is the image width and height divided by the tile size, rounded up. A level smaller than one tile is a single tile.
- Example: a 17x11 inch scan has 1 tile at 150 DPI and 4 tiles (2x2) at 300 DPI. A 6x1 inch sticker has 1 tile at each level.
- Zoomed out, only the 150 DPI level loads. As the user zooms in, 300 DPI tiles load, only for the part on screen.
- While sharper tiles load, the blurrier version stays visible. The user never sees a blank area.
- Tiles are created by the Onboarder's processing pipeline.

## Onboarder
Status: built. Route: `/onboard`.
Purpose: add one scan to the archive with minimal manual work.

### Input
- The user uploads one PNG at a time. Every scan is 11x17 inches at 600 DPI (6600 x 10200 pixels in either orientation), with the background already removed (transparent).
- The user also enters a title, date, description and tags. Only the title is required.

### Processing
1. Find the true size of the work: detect the area that is not transparent and crop to it. A full-sheet map keeps nearly the whole image. A small sticker becomes a small image.
2. Cut the cropped image into tiles at 150 DPI and 300 DPI, using the tile size above.
3. Tiles are WebP with transparency, quality about 85. The original cropped PNG is kept separately for archive use only.
4. Small works need fewer levels and fewer tiles than large works.
5. Save tiles in `public/onboarded-items/`, the real size in inches, and the item's information in `public/items.json` so the Explorer and Viewer can use it.

### Preview
- After processing, show the result in the same Viewer used on the item page, so it looks exactly as it will in the archive.
- The user can then Save to add it to the archive, or Discard to throw it away. Nothing appears in the Explorer until Save.

### Feedback
- Show a plain progress state while processing (a few steps, for example "Cropping", "Creating tiles"), and a clear message if it fails.
- The image-processing helper requires Python 3 and Pillow. Start it from the repository root in a second terminal with `./.venv-viewer/bin/python -m scripts.onboarder_helper`, alongside `npm run dev`. The helper listens locally on `127.0.0.1:8001`.
