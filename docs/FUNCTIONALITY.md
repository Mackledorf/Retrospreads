# Functionality

## Site structure
Three main areas: Explorer (browse and search), Viewer (view one item), and Onboarder (add items). The site name links to the Explorer at `/`; the header menu's Upload link opens the Onboarder at `/onboard`. There is no About page or route. Page headings remain available to screen readers but are hidden visually.
- On the Explorer and item pages, the header shows `/spreads` or `/spreads/scan-name` to the left of the centered site name. On other subpages, it shows the current page name after the site name.
- The header menu switches between light and dark modes. Light is the default, and the chosen mode is remembered between visits. The menu remains open after changing appearance and closes when Upload is selected, when clicking outside it, or when Escape is pressed. Explorer selections remain unchanged while their active styling is temporarily hidden.

## Explorer
Status: built. Route: `/`.
Purpose: browse and search the whole archive.

### Views
- Two views, switchable by a control: gallery (grid of images) and list (one row per item).
- The chosen view stays when the user searches or scrolls.
- List view shows each item's title, year, size, type, and tags. The full stored date is unchanged.

### Gallery view
- The user chooses 1, 2, 3 or 4 columns with a control.
- Each image tile is square. Images keep their original proportions inside the tile without cropping. The column count changes how large they look.
- Sample scans use square, transparent WebP placeholders until real scans are onboarded.

### List view
- Rows show no thumbnails. The user chooses 1x, 1.5x, 2x, or 3x row height; text stays the same size.

### Search
- One search bar matches items by their tags, including partial matches (for example "fam" matches "family").
- Results update the current view. An empty search shows everything.

### Scrolling
- No pages and no "items per page". More items load automatically as the user nears the bottom.
- Items come from `public/items.json` and load in batches. Saved Onboarder items are added to this archive data.

### Settings memory
- The site remembers the chosen view, column count and row size between visits.

### Tags
- Every item has an optional single type describing its format and zero or more tags describing its subject. Older items without a type remain valid.
- Explorer only reads and searches tags. Adding and editing tags belongs to the Onboarder.

## Viewer
Status: built. Route: `/items/:id` (replaces the old Item detail page). An unknown id shows the not-found state.
Purpose: view one scanned item.

### Layout
- The scan is the focus and fills the available page width.
- Below the scan, show zoom percentage, year, size, type, tags, and grid-square size in that order. The title appears in the header instead.
- The header site name links to the Explorer, which keeps the user's previous search, view and scroll position.

### Fit and zoom
- Zoom percentages are relative to true physical size. 100% means one inch of the work is 96 screen pixels.
- Each work opens at the smaller of "fit entirely inside the viewing area" and 100%. A large scan opens fitted. A small work opens at true size, centered, and is never enlarged to fill the box.
- Maximum zoom is 200% for every work. Minimum zoom is the opening zoom.
- Pinch to zoom. Two-finger trackpad scrolling, mouse-wheel scrolling, and dragging pan the work when zoomed in. Mouse and trackpad double-clicks do not zoom.
- At maximum zoom, prevent further pinch-in movement and briefly suppress following scroll events so a zoom gesture does not become a pan.
- Keep the chosen position while zooming. For scans with a grid, limit panning to the viewing area visible at opening; for scans without a grid, limit panning to the image boundaries. At minimum zoom, center the work in the viewing area.
- A grid behind scans with known physical dimensions moves and scales with the scan. Its squares represent one inch below 100% zoom, half an inch from 100% to below 150%, and a quarter inch from 150% through 200%. Opaque parts of the scan cover the grid. Images without known dimensions have no grid.
- Show the current physical zoom as a whole percentage rounded down and the current grid-square size. When physical dimensions are unknown, show “—” for both.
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
- The user also enters a title, date, description, one optional type, and tags. Only the title is required.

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
