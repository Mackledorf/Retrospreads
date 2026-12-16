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
- The scan always starts fully visible inside its box, with its proportions kept. It is never cropped or stretched.
- The user can zoom in and out (scroll wheel or pinch, plus plus/minus buttons) and drag to move around when zoomed in.
- The user cannot zoom out smaller than the fitted size.
- A "fit to box" button returns to the starting view.
- A small work fills the box just as a large one does.

### Image detail and loading (tiling)
- Each scan is stored as multiple quality levels cut into small square tiles.
- Zoomed out, the site loads only the low-detail tiles. As the user zooms in, it loads sharper tiles, and only for the part of the scan that is on screen.
- Example for an 11x17 scan at 600 DPI: fully zoomed out uses 150 DPI tiles, mid zoom uses 300 DPI, and fully zoomed in uses 600 DPI.
- While sharper tiles load, the blurrier version stays visible. The user never sees a blank area.
- Tiles are created by the Onboarder's processing pipeline.

## Onboarder
Status: built. Route: `/onboard`.
Purpose: add one scan to the archive with minimal manual work.

### Input
- The user uploads one PNG at a time. Every scan is 11x17 inches at 600 DPI (6600 x 10200 pixels), with the background already removed (transparent).
- The user also enters a title, date, description and tags. Only the title is required.

### Processing
1. Find the true size of the work: detect the area that is not transparent and crop to it. A full-sheet map keeps nearly the whole image. A small sticker becomes a small image.
2. Cut the cropped image into tiles at several detail levels, as described in the Viewer section. The top level is the full 600 DPI crop. Each lower level is half the size of the one above it.
3. Stop adding lower levels once the whole image is small enough to load at once (about 1000 pixels on its longest side).
4. Small works need fewer levels and fewer tiles than large works.
5. Save tiles in `public/onboarded-items/`, the real size in inches, and the item's information in `public/items.json` so the Explorer and Viewer can use it.

### Preview
- After processing, show the result in the same Viewer used on the item page, so it looks exactly as it will in the archive.
- The user can then Save to add it to the archive, or Discard to throw it away. Nothing appears in the Explorer until Save.

### Feedback
- Show a plain progress state while processing (a few steps, for example "Cropping", "Creating tiles"), and a clear message if it fails.
- The image-processing helper requires Python 3 and Pillow. Start it from the repository root in a second terminal with `./.venv-viewer/bin/python -m scripts.onboarder_helper`, alongside `npm run dev`. The helper listens locally on `127.0.0.1:8001`.
