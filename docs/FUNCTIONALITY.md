# Functionality

## Site structure
Three main areas: Explorer (browse and search), Viewer (view one item), and Onboarder (add items). The site name links to the Explorer at `/spreads`; `/` forwards there. The header menu's Upload link opens the Onboarder at `/upload`. The former `/items/:id` and `/onboard` routes are not retained. There is no About page or route. Page headings remain available to screen readers but are hidden visually.
- On the Explorer, item and Upload pages, the header shows `/spreads`, `/spreads/scan-name` or `/upload` to the left of the centered site name. On other subpages, it shows the current page name after the site name.
- The header menu switches between light and dark modes. Light is the default, and the chosen mode is remembered between visits. The menu remains open after changing appearance and closes when Upload is selected, when clicking outside it, or when Escape is pressed. Explorer selections remain unchanged while their active styling is temporarily hidden.

## Explorer
Status: built. Route: `/spreads`.
Purpose: browse and search the whole archive.

### Views
- Two views, switchable by a control: gallery (grid of images) and list (one row per item).
- The chosen view stays when the user searches or scrolls.
- List view shows each item's title, year, size, type, and tags. The full stored date is unchanged.

### Gallery view
- The user chooses 1, 2, 3 or 4 columns with a control.
- In two-, three-, and four-column views, each image tile is square. In one-column view, the scan is sized like its opening Viewer view. Images keep their original proportions without cropping.
- New scans have up to two WebP gallery thumbnails, with maximum sides of 1024 and 3072 pixels. The browser selects a suitable size for the column width and display density; small sources are not enlarged or duplicated. Older scans without these variants retain their existing gallery image.
- An empty archive shows the empty-results state until scans are onboarded.

### List view
- Rows show no thumbnails. The user chooses small, medium, large, or larger row height; text stays the same size.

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
Status: built. Route: `/spreads/:id`. An unknown id shows the not-found state.
Purpose: view one scanned item.

### Layout
- The scan is the focus and fills the available page width.
- Below the scan, show zoom percentage, year, size, type, and grid-square size in that order. The title appears in the header instead.
- The header site name and `/spreads` prefix link to the Explorer, which keeps the user's previous search, view and scroll position.
- The Viewer keeps a stable canvas extending to all browser edges. Any zoom above the opening view slides the header, footer and viewing-area outline together. The zoom and grid-size readings remain visible and use white over scan areas up to 50% brightness and black over brighter areas where they overlap the scan, otherwise staying gray. Fully zooming out slides both bars back in. Hovering either edge or focusing the header reveals both as overlays. The header always has bottom padding matching its top padding. Touchscreens restore the bars by zooming back out.

### Fit and zoom
- Zoom percentages are relative to true physical size. 100% means one inch of the work is 96 screen pixels.
- Each work opens at the smaller of "fit entirely between the header and footer" and 100%. A large scan opens fitted. A small work opens at true size, centered, and is never enlarged to fill the box.
- Maximum zoom is 300% for every work. Minimum zoom is the opening zoom.
- Pinch to zoom. Two-finger trackpad scrolling, mouse-wheel scrolling, and dragging pan the work when zoomed in. Mouse and trackpad double-clicks do not zoom.
- At maximum zoom, prevent further pinch-in movement and briefly suppress following scroll events so a zoom gesture does not become a pan.
- Keep the chosen position while zooming. For scans with a grid, limit panning to the viewing area visible at opening; for scans without a grid, limit panning to the image boundaries. At minimum zoom, center the work in the viewing area.
- A grid behind scans with known physical dimensions moves and scales with the scan. Its squares represent one inch below 100% zoom, half an inch from 100% to below 150%, and a quarter inch from 150% through 300%. While panning, a grid fades in over the scan at 25% opacity and fades out afterward. Images without known dimensions have no grid.
- Show the current physical zoom as a whole percentage rounded down and the current grid-square size. When physical dimensions are unknown, show “—” for both.
- The work is never cropped or stretched.

### Measure Mode
- Double-click the scan while zoomed in to enter or exit Measure Mode. Fully zooming out also exits it. The Upload preview is unchanged.
- Keep the grid overlay visible when the scan has known dimensions. Show a measurement footer instead of the scan details, with width × height and point size between the zoom and grid readings.
- Drag a box on the scan to measure it. The box stays attached to the scan when panning or zooming and is limited to the scan's edges. Display dimensions in inches rounded to 0.05, and the unrounded height multiplied by 72 as a whole-number point size.
- Clicking the canvas clears the box and its readings without leaving Measure Mode; dragging still draws a new box.
- Scans without physical dimensions still allow a box, but show “—” for both measurements and have no grid.

### Image detail and loading (tiling)
- New scans are stored at two detail levels cut into tiles: 200 DPI and 400 DPI. 400 DPI is the sharpest level.
- All works use the same tile size: 2550 x 1650 pixels (one setting in one place, so it can be changed). A level's grid is the image width and height divided by the tile size, rounded up. A level smaller than one tile is a single tile.
- Example: a 17x11 inch scan has 4 tiles (2x2) at 200 DPI and 9 tiles (3x3) at 400 DPI. A 6x1 inch sticker has 1 tile at each level.
- Below 150% zoom, only the 200 DPI level is displayed. At 150% and above, 400 DPI tiles load for the part on screen, regardless of display density.
- While sharper tiles load, the blurrier version stays visible. The user never sees a blank area.
- Tiles are created by the Onboarder's processing pipeline.

## Onboarder
Status: built. Route: `/upload`.
Purpose: add one scan to the archive with minimal manual work.

### Input
- The user uploads one PNG at a time at 400 DPI with the background already removed (transparent).
- Upload opens the file picker and shows the chosen filename; another file can be selected before processing. Process scan remains unavailable until a file, name, year, type, and at least one tag are provided, and both controls remain unavailable while processing or while a preview awaits saving or discarding.
- The scan must cover an 11x17 inch sheet at 400 DPI, in either orientation. Excess is trimmed equally from opposite edges; a scan smaller than the sheet is rejected.
- The user enters a name, a four-digit year, one type, and at least one tag. Size in inches is calculated from the cropped image at 400 DPI. Existing full dates and descriptions remain intact.
- Show the calculated size as soon as cropping finishes. Display scan dimensions throughout the site rounded to the nearest 0.05 inch, with two decimal places; retain the calculated dimensions for the Viewer.

### Processing
1. Center-crop excess scan area to an 11x17 inch sheet, then detect the area that is not transparent and crop to it. A full-sheet map keeps nearly the whole image. A small sticker becomes a small image.
2. Cut the cropped image into tiles at 200 DPI and 400 DPI, using the tile size above.
3. Tiles are WebP with transparency, quality about 85. The cropped 400-DPI PNG is kept separately for archive use only.
4. Small works need fewer tiles than large works.
5. Save tiles in `public/onboarded-items/`, the real size in inches, and the item's information in `public/items.json` so the Explorer and Viewer can use it.

### Preview
- After processing, show the result in the same Viewer used on the item page, so it looks exactly as it will in the archive.
- The user can then Save to add it to the archive, or Discard to throw it away. Nothing appears in the Explorer until Save.

### Feedback
- Show a plain progress state while processing (a few steps, for example "Cropping", "Creating tiles"), and a clear message if it fails.
- The image-processing helper requires Python 3 and Pillow. Start it from the repository root in a second terminal with `./.venv-viewer/bin/python -m scripts.onboarder_helper`, alongside `npm run dev`. The helper listens locally on `127.0.0.1:8001`.
