# Functionality

## Site structure
Three main areas: Explorer (browse and search), Viewer (view one item), and a local-only Onboarder (add items). The site name links to the Explorer at `/spreads`; `/` forwards there. In local development, the header's Upload link opens the Onboarder at `/upload`. Public builds are browse-only and do not expose the Upload link or route. The former `/items/:id` and `/onboard` routes are not retained. There is no About page or route. Page headings remain available to screen readers but are hidden visually.
- On the Explorer, item and Upload pages, the header shows `/spreads`, `/spreads/scan-name` or `/upload` to the left of the centered site name. On other subpages, it shows the current page name after the site name.
- Dark mode is the only active appearance; previously saved light-mode preferences do not change it.
- A production host must serve the built site and send direct page requests to `index.html`, so refreshing a scan URL opens the Viewer. `/index.html` also forwards to `/spreads`.
- GitHub Pages must use **GitHub Actions** as its publishing source, not a branch. The deployment workflow builds and publishes the site at the root of `retrospreads.com` on pushes to `main`.

## Spreadmaker
Status: paused. The current developer-only prototype is retained at `/spreadmaker` for reference, but further work is on hold. Spreadmaker may be reimplemented later. It has no navigation link and uses a standalone shell without changing the existing site header.
- Start by choosing Book or Map. Spreadmaker state is temporary and is not saved to or uploaded into the archive.
- For a Book, choose Pages or Spreads, then select multiple PDFs, a folder, or drop PDF files. Files are sorted by filename using numeric ordering. Pages treats each PDF's first page as one book page, placing the first page on the right; Spreads treats each PDF's first page as one complete left-right spread. Page navigation and a fold-angle control adjust the 3D book preview.
- PDFs are embedded using the browser's built-in PDF viewer; embedded preview support depends on that browser. Each panel keeps a filename and an Open PDF link as a fallback. Only page one of each selected PDF is used.
- For a Map, enter the width and height of one face. Drag the blue side handles, or use arrow keys while focused, to set the number of columns and rows (1–20 each). The page shows the overall dimensions and a gray face grid; the preview provides fold and rotation controls.
- The tool is not connected to Onboarder or archive persistence. Book upload integration remains deferred; map scans are handled by the separate Onboarder Map mode.

## Explorer
Status: built. Route: `/spreads`.
Purpose: browse and search the whole archive.

### Views
- Two views, switchable by a control: gallery (grid of images) and list (one row per item).
- The chosen view stays when the user searches or scrolls.
- List view shows each item's Topic, Brand, Year, Type, and Size, in that order. The full stored date is unchanged.

### Gallery view
- The user chooses 2, 4, 6 or 8 equal-width columns with a control. Existing saved size choices remain selected.
- Images stack independently at their natural proportions. In archive order, each image is assigned to the shortest estimated column, with ties going left to right; column estimates include image proportions and gaps. Saved dimensions reserve space while images load; images without them initially use a square estimate, corrected when their thumbnails load. Shared-source spread thumbnails show their selected areas.
- New scans have up to two WebP gallery thumbnails, with maximum sides of 1024 and 3072 pixels. The browser selects a suitable size for the column width and display density; small sources are not enlarged or duplicated. Older scans without these variants retain their existing gallery image.
- An empty archive shows the empty-results state until scans are onboarded.

### List view
- Rows show no thumbnails. The user chooses small, medium, large, or larger row height; text stays the same size.
- The default order is most recently uploaded first. Selecting a column heading cycles through ascending, descending, and the default order. Sorting covers the entire result set before items are loaded in batches.
- Selecting a Topic opens its scan. Selecting a Brand, Year, Type, or Size filters that column and adds its value to Search; selecting it again clears that filter. Filters from different columns combine, with one table selection per column.

### Search
- Plain search text matches Topic, Brand, Year, Type, or Size as a phrase, including partial matches. Commas separate phrases; different-column phrases must all match, while complete values from the same column match either value.
- A selected table filter restricts results to its column. Typing another complete value from that column includes either value; other typed phrases narrow the results across all columns. Four-digit years, optionally followed by `s`, are recognized even if the archive has no scan from that year.
- Use quotation marks for a phrase containing a comma. A table selection adds quotation marks when needed; two consecutive quotation marks represent a quotation mark inside a quoted phrase.
- Typing `(year:ascending)` or `(year:descending)` sorts by Year. The same syntax works with Topic, Brand, Type, and Size; column headings and the search text stay synchronized. If multiple sort commands are entered, the last one applies.
- Typing either parenthesis inserts a matched pair, with the cursor between them. Typing a closing parenthesis immediately before the existing closing parenthesis moves past it instead.
- Results update the current view. An empty search shows everything.

### Scrolling
- No pages and no "items per page". More items load automatically as the user nears the bottom.
- Items come from `public/items.json` and load in batches. Locally saved Onboarder items and gallery thumbnails are added to the site. Republish after an upload, edit, or deletion to update the public site.

### Settings memory
- The site remembers the chosen view, column count and row size between visits.
- Upload uses the chosen Explorer row size for saved scans and new spread fields, including in edit and delete modes.

### Metadata
- Each new item has one Topic, one Brand, and one type; its saved year follows its source and may be blank. Older items without a type or brand remain valid. A Brand can contain a comma.
- Explorer reads and searches scan metadata. Adding and editing metadata belongs to the Onboarder.
- Older entries with a title and zero or one tag are read as Topic and Brand. Entries with multiple old tags show an error until one brand is chosen in the archive data; no tags are silently discarded.

## Viewer
Status: built. Route: `/spreads/:scan-name`. Topics are saved as URL-safe lowercase addresses; duplicate topics get a number, such as `/spreads/ad-2`. Older ID links and earlier topic-based addresses redirect to the current address. An unknown scan shows the not-found state.
Purpose: view one scanned item.

### Layout
- The scan is the focus; the Viewer fills the available page width.
- Below the scan, show zoom percentage, Brand, Year, Type, Size, and grid-square size in that order. The topic remains in the header.
- The header site name and `/spreads` prefix link to the Explorer, which keeps the user's previous search, view and scroll position.
- The Viewer keeps a stable canvas extending to all browser edges. Any zoom above the opening view slides the header, footer and viewing-area outline together. The zoom and grid-size readings remain visible and use white over scan areas up to 50% brightness and black over brighter areas where they overlap the scan, otherwise staying gray. Fully zooming out slides both bars back in. Hovering either edge or focusing the header reveals both as overlays. The header always has bottom padding matching its top padding. Touchscreens restore the bars by zooming back out.

### Fit and zoom
- Zoom percentages are relative to true physical size after screen measurement. On first opening a scan, visitors can match a line to the long edge of a standard payment card; the measurement is saved locally. Until measured, physical zoom is unavailable, though browsing and fit remain available. Measure again after moving to another screen or changing display scaling or browser zoom; the site requests this when it detects a change, but cannot detect every screen change.
- Each spread opens centered and fully visible within the browser width and between the header and footer. Scale it to the exact fit, capped at 300%. For shared sources, use the selected spread's area, not the full source, to determine the opening view. Scans without known physical dimensions retain their existing fit.
- Maximum zoom is 300% for every work. The minimum allows the entire source, including its rotated bounds, to fit between the header and footer and within the screen width.
- Pinch to zoom. Two-finger trackpad scrolling, mouse-wheel scrolling, and dragging pan the work when zoomed in. Mouse and trackpad double-clicks do not zoom.
- At maximum zoom, prevent further pinch-in movement and briefly suppress following scroll events so a zoom gesture does not become a pan.
- Keep the chosen position while zooming. Pan bounds are absolute and depend only on the source file, never on zoom or the selected spread: the screen's center may travel anywhere over the source, so the source can never fully leave the screen. Zoom toward the pointer without crossing those bounds or jumping at an edge. At minimum zoom, center the source.
- Use the Canvas OpenSeadragon drawer in all browsers to preserve smooth scan edges. Touch pinch uses one gesture pipeline; trackpad gesture events are used only on non-touch devices.
- Viewer grid, region, bar, and contrast work is coalesced to animation frames. Canvas color sampling pauses during active pan/zoom and resumes after motion settles.
- A grid behind scans with known physical dimensions moves and scales with the scan. Its squares represent one inch below 100% zoom, half an inch from 100% to below 150%, and a quarter inch from 150% through 300%. While panning, a grid fades in over the scan at 25% opacity and fades out afterward. Images without known dimensions have no grid.
- Show the current physical zoom as a whole percentage rounded down and the current grid-square size. When physical dimensions are unknown, show “—” for both.
- Before the screen has been measured, clicking or keyboard-activating the zoom percentage opens the screen-measurement dialog. After measurement, it toggles between 100% physical zoom and the opening scale-to-fit view. Fit stays between the header and footer and is capped at 300%.
- The source is never stretched. A focused shared-source spread displays the source around its highlighted area, with the surrounding source dimmed where visible. Clicking outside all spread areas clears the dimming without changing the address or view; an ongoing selection animation continues. Selecting a spread restores focus.
- Spread areas on the same source are clickable and keyboard accessible. Hovering an area other than the focused spread lightens it; when no spread is focused, hovering an area darkens it instead. Enclosed areas take priority over their enclosing areas for hover and click cycling; the focused area is never highlighted on hover. Keyboard focus has a visible outline. Clicking repeatedly where areas overlap cycles between them. Selecting a spread centers and straightens it at its opening fit; users can still pan afterward. Animate the transition unless reduced motion is requested, and reuse the source tiles.

### Measure Mode
Status: temporarily disabled. The following describes its behavior when enabled.
- Double-click the scan while zoomed in to enter or exit Measure Mode. Fully zooming out also exits it. The Upload preview is unchanged.
- Keep the grid overlay visible when the scan has known dimensions. Show a measurement footer instead of the scan details, with width × height and point size between the zoom and grid readings.
- Drag a box on the scan to measure it. The box stays attached to the scan when panning or zooming and is limited to the scan's edges. Display dimensions in inches rounded to 0.1, and the unrounded height multiplied by 72 as a whole-number point size.
- Clicking the canvas clears the box and its readings without leaving Measure Mode; dragging still draws a new box.
- Scans without physical dimensions still allow a box, but show “—” for both measurements and have no grid.

### Image detail and loading (tiling)
- New scans are stored at two detail levels cut into tiles: 200 DPI and 400 DPI. 400 DPI is the sharpest level.
- All works use the same tile size: 2550 x 1650 pixels (one setting in one place, so it can be changed). A level's grid is the image width and height divided by the tile size, rounded up. A level smaller than one tile is a single tile.
- Example: a 17x11 inch scan has 4 tiles (2x2) at 200 DPI and 9 tiles (3x3) at 400 DPI. A 6x1 inch sticker has 1 tile at each level.
- Below 150% zoom, only the 200 DPI level is displayed. At 150% and above, 400 DPI tiles load for the part on screen, regardless of display density.
- While sharper tiles load, the blurrier version stays visible. The user never sees a blank area.
- Tiles are created by the Onboarder's processing pipeline.

## MOBILE SCREENS ONLY
- These rules apply at widths up to 768 CSS pixels, including narrow browser windows. All wider-screen behavior remains unchanged, including saved desktop preferences.
- Show only the centered site name in the header; it remains the link back to the Explorer.
- Keep the Explorer's view switch and Search. Hide column-count and row-size controls, use two independent gallery columns with natural image heights, and remove the Type and Size columns from mobile list view. Topic and Brand share the remaining width, while Year sizes to its longest visible value with consistent gaps.
- Use a random default scan order in both Explorer views, refreshed on page reload and kept while navigating between the Explorer and Viewer. Explicit sorting still applies.
- On Viewer pages, do not request screen measurement and do not show the zoom, grid-size, Type, or Measure screen controls.
- Place rotation at the left of the Viewer header and fullscreen at the right. The controls do not have hover-state color changes. The rotation icon starts counterclockwise, switches to clockwise after the first activation, and restores the original orientation on the second activation.
- Keep the header and details footer visible at every zoom level. Activating fullscreen hides both bars; the rotation and fullscreen controls remain available until fullscreen is exited.
- Keep the mobile footer to three lines: Title, Brand, then Year, Type, and Size separated by default-gray pipes. Do not append the year to Title and do not show a footer expansion control.

## Onboarder
Status: built for local development only. Route: `/upload`.
Purpose: add a single scan, one source with one or more spreads, or one map assembled from a grid of scans to the archive.

### Map upload
- Map mode is available only in local development through the Map toggle beside `/upload`. It is exclusive with Source, Edit, and Delete. It does not change the normal single-scan and spread upload modes.
- Choose Vertical (11 × 17 inches) or Horizontal (17 × 11 inches), then enter the number of scans wide and tall. Upload exactly that many PNG scans; their numbered order is left-to-right, then top-to-bottom, and can be adjusted before processing. The initial maximum is 12 scans.
- Map scans are assumed to be 400 PPI PNGs with transparent backgrounds, like regular Onboarder scans. A horizontal source measuring 6800 × 4680 pixels is centered and cropped to the 6800 × 4400 pixel 17 × 11 inch scan area; vertical scans are normalized to 4400 × 6800 pixels. Smaller scans are rejected.
- Place scans edge-to-edge without overlap or alignment correction. Preserve each scan's cell dimensions and trim only the transparent exterior of the assembled map. Calculate the map's physical dimensions from its 400 PPI pixel dimensions.
- Keep one metadata row for the map: Topic and Brand are required, Year is optional, Type is Map, and Size is calculated. Processing creates one standalone Map item with the full map preview; it does not create one item per scan or a shared source.
- Generate 200 and 400 PPI tiles and thumbnails from the assembled map without holding the entire composite in memory. The total request is limited to 512 MB and the assembled map to 360 million pixels. Original scan files remain temporary in the local preview and are removed when the map is saved or canceled.

### Input
- In the regular single-scan and spread flows, the user uploads one PNG at a time at 400 DPI with the background already removed (transparent). It can represent a single item or a source shared by spreads. Map mode has a separate multi-file workflow.
- Before processing, show the selected source fitted within the preview and a Rotation (degrees) field that steps by 0.1 degrees. The Viewer zoom and pan gestures work here, with zoom and grid-size readings in the bottom corners. The grid stays aligned to the screen while the scan rotates and changes with zoom using the Viewer's physical grid sizes; positive values turn clockwise.
- The unprocessed source preview fits the scan's solid opaque edges rather than the surrounding transparent 11x17 sheet, using the same half-opacity threshold as processing.
- Upload opens the file picker and shows the chosen filename; another file can be selected before processing. An X in the filename field cancels the draft or a safely discardable preview. Header Source, Edit and Delete are unavailable while a file is selected.
- Once a file is selected, the first row holds a single item's details. Add spread turns it into the source row and appends one empty spread row per click. Backspace in the empty Topic of any spread row removes that row, returning focus to the row above (or the first Topic). Saved scans are visible only while no file is selected.
- For a single item, Process scan requires Topic, Brand, and Type. When spreads are added, it requires the source Topic and each spread's Topic, Brand, and Type; source Brand and Type are optional. Year is optional; a provided year must be four digits, optionally followed by `s` (for example, `1950s`). After processing starts, entry fields and adding or removing rows remain unavailable, including after an error, until the upload is saved or canceled.
- The scan must cover an 11x17 inch sheet at 400 DPI, in either orientation. Excess is trimmed equally from opposite edges; a scan smaller than the sheet is rejected.
- Each spread has a Topic, one Brand, a Year, and one Type. Its Size is calculated from its selected source area at 400 DPI. New-upload spread years follow the source year during entry and cannot be edited separately; they remain blank if the source year is blank.
- Show each calculated size as soon as its area is drawn. Display dimensions throughout the site rounded to the nearest 0.1 inch, with one decimal place; retain the calculated dimensions for the Viewer.

### Processing
1. Center-crop excess scan area to an 11x17 inch sheet, then detect the first solid scan edges and crop to them. Pixels below half opacity and isolated one-pixel fringes do not extend the crop; a full-sheet map keeps nearly the whole image. A small sticker becomes a small image.
2. Apply the source rotation once, trim the transparent padding again, then cut the cropped image into tiles at 200 DPI and 400 DPI, using the tile size above.
3. Tiles are WebP with transparency, quality about 85. The cropped image is held in memory temporarily; neither the uploaded original nor the cropped PNG is kept as an archive file.
4. Small works need fewer tiles than large works.
5. On Save, upload the tiles once to a Closed child channel named for the item or source Topic in the Retrospreads Are.na channel, with one image block per tile. The channel is publicly viewable, but only collaborators can add content. Save gallery thumbnails in `public/scan-thumbnails/` and metadata and tile addresses in `public/items.json`. A single item uses the whole processed image and has no shared-source record; spreads use cropped thumbnails and retain their source areas. Spread areas are trimmed to the same solid edges during save and edit. Older published scans retain a local tight fit area or a tightened spread area without changing their source tiles. Local preview files contain only thumbnails, tiles, and metadata; remove them after a successful save.

### Preview
- After processing, show the rotated source in the same Viewer used on the item page, with zoom and grid-size readings over the bottom corners of the scan.
- For a single item, use the whole processed image without selecting an area. With spread rows, select a spread row, click two endpoints to draw the first edge, then drag that edge outward to form its area; repeat for every spread. The source row does not need an area. The first edge is the width or height according to its direction. Areas may overlap and can be redrawn before saving. Each area's angle straightens its gallery thumbnail and its Viewer without changing the source tiles. Keyboard users can focus the preview, press Enter to create an area, move it with arrow keys, resize it with Shift and arrow keys, rotate it with Control and arrow keys, and cancel an unfinished selection with Escape.
- Upload turns green when the preview is ready; for spread rows, it is available after every spread has an area. Choose Upload, then Confirm to add the item or spreads to the archive. Nothing appears in the Explorer until confirmed.
- If an Are.na request is interrupted and its outcome is uncertain, keep the preview and check the local archive and Are.na before removing an incomplete source channel. Do not retry an uncertain request automatically.

### Deletion
- Saved scans appear newest first when no file is selected, grouped beneath their source where available. On the Upload page, the header Delete control enables selection of individual spreads, not source rows; select scans, choose Delete in the toolbar, then choose Confirm. Toggle the header control again to cancel.
- Confirming removes each selected scan's gallery thumbnails and archive entry. A shared Are.na source channel is removed only when its last spread is deleted; a standalone scan's channel is removed with that scan. Are.na may retain individual blocks after channel deletion. If deletion is interrupted, retry to check and finish it; errors remain visible.
- Deleting a channel directly in Are.na does not automatically remove its site listing.

### Editing
- On the Upload page, Edit makes saved scan topics, brands, and types editable in their rows. Standalone scans also have an editable year; spreads with a source display its year instead. Select a row outside its text fields to open its source and redraw its area; calculated size changes with the area. Choose Save and then Confirm to save all changed rows, or toggle Edit to discard them. Editing an area reuses the saved tiles and regenerates its local thumbnail; it does not change the Are.na channel.
- Changing a topic changes its address while preserving old addresses as redirects. Changing a year replaces the saved date with that year; full dates remain intact when their year already matches. Clearing a source year permanently clears its spreads' dates. These edits change the local archive, not the Are.na channel.
- Source title, Brand, Year, and Type are editable. A source's year applies to all its child spreads and cannot be changed individually. Existing sources start with blank Brand, Year, and Type until entered. Source size remains calculated from the scan dimensions and DPI. Saving a changed source title also renames its Are.na channel; if interrupted, retry the edit to finish it.

### Replacing a source
- Source mode selects one standalone scan or shared-source row, not an individual spread. Select Upload and a replacement PNG, then Process scan; there is no preview or confirmation. The replacement must be the same scan with matching dimensions and placement; lighting adjustments are allowed. The original rotation is reused where saved; older scans require entering it when it is not zero.
- Preserve item addresses, details, sizes, and spread areas. Save source rotation and crop geometry for future replacements. Check the replacement against the existing source tiles; if dimensions, transparent edges, or alignment cannot be verified, stop without changing the saved scan.
- Generate replacement tiles and all affected gallery thumbnails before updating the archive. Keep a recoverable record of interrupted publishing; retry with the same file and rotation, and check Are.na if a request's outcome is uncertain.
- Old local thumbnails are removed after the archive update. To avoid breaking the public site, old Are.na tiles remain connected until the updated site is published. After publishing, open Source mode again to check and remove their channel connections. Are.na may retain the underlying files. Cleanup failures are reported and can be retried by reopening Source.

### Feedback
- While a file is selected, a centered status line beside Add spread shows, in priority order: the current processing step with elapsed time (checking the processor, uploading and cropping, or creating tiles and preview images), any error with its code, or the reason Process scan is unavailable with a code (for example `source_year_invalid`). Show a clear message if processing fails; offer Retry tiles only after tile creation fails.
- The image-processing helper requires Python 3 and Pillow. Start it from the repository root in a second terminal with `./.venv-viewer/bin/python -m scripts.onboarder_helper`, alongside `npm run dev`. The helper listens locally on `127.0.0.1:8001`.
- Restart an already running helper after updating the site; the Upload page refuses to process scans with an outdated helper.
- Put a write-enabled Are.na personal access token in the Git-ignored `.env.local` file as `ARENA_ACCESS_TOKEN=...`. The token stays on the local computer and is not included in the public site. The Retrospreads channel must be public and allow the account to add scans.
- If the helper restarts, a regular scan preview awaiting tile creation expires and must be processed again after reloading the page. A Map preview keeps its temporary scans on disk and can retry tile creation while that preview remains open. Temporary preview files are removed after save or cancel.
