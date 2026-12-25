# Styles

## Rules
- All colors, spacing, type, line, and shape values come from the CSS variables in `src/styles/tokens.css`. Never hardcode these values.
- Reuse components in `src/components/` before creating a new one.
- Match the naming, file structure and patterns already in the repo.
- Update this file when a token or shared component is added or changed.

## Branding and content exclusions
- No logo, logotype, mascot, or generated brand identity on the site; the site name is plain text. The supplied RS image is used as the browser favicon.
- No taglines, slogans, marketing copy, or descriptive quips.
- No helper text, hints, tips, tooltips or explanatory captions unless requested. Labels are short and literal.
- Placeholder text only where needed, marked `TODO`.

## Visual direction
Minimal, high-contrast, in the spirit of Are.na: black and white surfaces, almost no decoration, the work is the content.

### Color
- Dark mode is the active appearance. Light mode's documented palette remains for future reference: white background with black text and lines; dark mode uses `#0d0d0d` for the background and `#f2f2f2` for text and lines, including behind transparent scans. The default gray is `#bfbfbf` in light mode and `#404040` in dark mode, used for the subpage header's site name, Viewer readings, disabled states, and optional hairlines.
- The Viewer and source rotation preview grids and outlines use optical gray `#d9d9d9` in light mode and `#262626` in dark mode. Use optical gray elsewhere only with user approval and a specific instruction.
- Spreadmaker uses the dedicated medium-blue accent token for its selection controls, drag handles, and fold guides. Its map faces use the existing default gray.
- Hover and active states invert the current foreground and background or use an underline. The Upload toolbar and deletion states follow their own rules below.
- Keep a visible foreground-colored focus outline on interactive elements except text boxes, which have no focus outline.

### Type
- One sans-serif system font stack (Helvetica Neue, Helvetica, Arial). No web fonts.
- Four sizes only: small (12px), body (14px), heading (20px), and site name (24px). Use regular and medium weights, with bold for the Viewer zoom and grid-size readings and Upload source rows.
- The site name in the header uses 24px, medium weight, -1% letter spacing, and a line height equal to the control height. On subpages, use the font's built-in letter-pair spacing for the site name. Page headings remain available to screen readers but are hidden visually.

### Spacing
- One spacing scale in tokens (4, 8, 16, 24, 48). Use the same page margin and the same gap between sections on every page.
- Controls are compact: one row, single line height, 8px padding.

### Shape
- No border radius, no shadows, no borders around images or cards.
- Buttons have 1px strokes to match the visible height of adjacent grouped controls; filled buttons use a stroke matching their fill. Related button groups (for example gallery/list or the four column options) and the search bar also have a 1px stroke. The selected button in a group is inverted, except while the header menu is open.
- The search bar and every button group share the same height and the same stroke weight.
- Normalize native Safari/WebKit search-field styling so the search bar keeps its square, single-stroke appearance.
- Foreground-colored hairlines (1px) are also allowed as dividers between list rows.

### Controls
- Icon-only buttons for the gallery/list switch, gallery column controls, and list row-size controls have accessible labels.
- The search bar is a single compact line with a plain placeholder: "Search".
- Use a row of buttons with the selected one inverted for choices of four or fewer options.

### Gallery
- Gallery images fill two, four, six, or eight equal-width columns, stacking independently at their natural proportions with the shared gallery gap. Distribute images to keep column heights approximately balanced. Shared-source spreads show their selected areas. No footer, title, date, border, radius or shadow under or around an image.

### Viewer
- The Viewer fills the available page width, with the selected spread centered and fitted between the header and footer up to 300%, and viewing readings and metadata below it.
- The viewing area follows the current background color, with a gray outline and a subtle gray grid behind scans of known physical size. While panning, the grid also fades over the scan at 25% opacity. Do not show zoom controls or a separate back link.
- When Measure Mode is enabled, keep the grid overlay visible and show a dashed selection box over the scan. The box is white when the average brightness inside it is up to 50%, black when brighter, and default gray when no scan is visible inside it. Show measurement and point-size readings between zoom and grid size in the footer instead of scan details. Measure Mode is temporarily disabled.
- Zoom and pan use the scan's built-in pointer, wheel and touch gestures.
- Zoom, Brand, Year, Type, Size and grid-square size are small text below the scan, in that order. Zoom and grid-square size are bold and use gray unless they overlap the scan, where they use white over areas up to 50% brightness and black over brighter areas.

### Header and nav
- The site name links to the Explorer. It is centered on the Explorer, item and Upload pages, with `/spreads`, `/spreads/scan-name` or `/upload` respectively on the left in the existing Upload-button style. On item pages, `/spreads` is also an Explorer link, uses the default gray, and underlines on hover; `/scan-name` uses the foreground color. Scan names are lowercase with spaces replaced by hyphens in the header only. Do not show separate Explorer or About navigation links.
- On other subpages, show the site name and slash in gray, followed by the current page name in the foreground color with spaces replaced by hyphens. Underline the site name when hovered using the same offset as Upload, without underlining the slash or page name.
- In local development, a text-only Upload link sits at top right and underlines on hover. On the Upload page, Source, Edit and Delete replace the Upload link, in that order; they underline on hover.
- Header top padding matches the 16px section gap and its own bottom padding is zero, except that the Viewer header always has matching bottom padding. The site-name link has no padding; header controls are vertically centered.


## Tokens

`src/styles/tokens.css` is the single source for interface colors and dimensions, including Spreadmaker's isolated blue accent and preview dimensions.

- **Color:** black and white, with semantic foreground and surface colors; red for deletion states, green for a ready upload, and blue for spread-selection outlines, lines, and markers; default gray `#bfbfbf` in light mode and `#404040` in dark mode; optical gray `#d9d9d9` in light mode and `#262626` in dark mode for the Viewer and source rotation preview grids and outlines only unless otherwise approved and specified by the user.
- **Spacing:** a reset value and a 4, 8, 16, 24, and 48 pixel scale.
- **Type:** Helvetica Neue, Helvetica, Arial, with 12, 14, 20, and 24 pixel sizes; regular and medium weights, plus bold for Viewer zoom and grid-size readings and Upload source rows.
- **Shape:** square corners, no shadows, one-pixel dividers, icon strokes, and visible focus outlines except on text boxes.
- **Layout:** shared page margin, compact control and icon sizes, and the Viewer height.
- **Motion and overlays:** the Viewer header, footer and viewing-area outline use a shared duration for slides; the panning grid overlay uses that duration for fades and a shared opacity. The shared-source dimming and hover overlays use their own opacity tokens.

Use token variables in component styles. Do not add one-off color, spacing, type, line, or shape values.

## Shared components

- **Icon:** shared inline SVG symbols for Explorer view, column and row controls, and Viewer zoom controls.
- **Button:** compact square control, with primary, quiet, and icon-only use.
- **Card:** unadorned linked item; gallery mode shows only its image.
- **PageLayout:** shared site header with a home-linked name and local upload controls, main region.
- **ImageGrid:** linked scans in gallery or list mode; list mode shows Topic, Brand, Year, Type, and Size columns without thumbnails.
- **FormInput:** labeled text input for Onboarder fields.
- **DeepZoomViewer:** scan area with drag and wheel/touch zoom.

Keep component styles grouped by component in `src/styles/components.css`.

## Layout

- Use the same page margin for the header, main content, and footer on every route.
- Main content uses 16px top and bottom padding.
- Keep page headings available to screen readers but visually hidden.
- Keep the header and footer aligned with the main content.
- Give images priority and use a fluid gallery grid with user-selectable columns.
- In list view, show Topic, Brand, Year, Type, and Size without thumbnails. All values use regular-weight small text; row-size controls change row height without changing text size.
- Upload rows match the selected Explorer list row size in normal, edit, delete, and new-spread views.
- Explorer list and Upload tables use seven equal column units: Topic and Brand each span two, and Year, Type, and Size each span one.
- Explorer list and Upload row text stays on one line and is clipped to keep rows at equal height.
- Hide the page scrollbar on every route while keeping scrolling available.
- Keep controls and links keyboard accessible with a visible foreground-colored focus outline, except on text boxes.
- On the item Viewer, the canvas extends to all four browser edges.

## Spreadmaker
Status: paused. The current developer-only prototype's styling is retained for reference and may be revisited or reimplemented later.
- Use a separate page shell without the Retrospreads site header or navigation link.
- Reuse the site's sans-serif type, spacing tokens, square controls, focus states, and minimal surfaces. The medium-blue Spreadmaker accent is limited to this tool.
- Use gray panels for the map preview and blue controls for its face-count handles and fold indicators.

## MOBILE SCREENS ONLY
- These rules apply at widths up to 768 CSS pixels and do not change layouts at wider desktop widths.
- Keep the header centered and show only the linked site name. Hide the route label and Upload/action controls.
- Keep the Explorer's gallery/list switch and Search, but hide gallery-column and list-row-size controls. Gallery view always renders two independent masonry-style columns with natural thumbnail heights and no row-based distribution.
- In list view, show Topic, Brand, and Year only; remove the entire Type column on mobile. Topic and Brand share the remaining width, while Year sizes to its longest visible value. Keep the gaps consistent; long values clip.
- In the Viewer, hide zoom, Type, grid-size, and screen-measurement controls. Place the rotation control at the top left and fullscreen at the top right. Neither control changes appearance on hover. The rotation button starts counterclockwise and changes to clockwise after activation.
- Keep the header and details footer visible at every zoom level. Fullscreen activation hides those bars while both icon buttons remain fixed and visible.
- Keep the mobile Viewer footer to three lines: Title on the first line, Brand on the second, and content-width Year, Type, and Size on the third with default-gray pipe dividers. All values wrap when needed; there is no footer expansion control.

## Explorer

- Keep the view toggle on the left, the search in the middle, and the size controls on the right in one compact row above the results.
- Use accessible labels on icon buttons without visible control labels.
- Gallery images have no footer, border, radius, or shadow, and retain their thumbnail aspect ratios.
- Keep list rows compact and scannable, with hairline dividers only.
- List headings are sortable; show a small foreground-colored upward or downward triangle beside the active heading. When table filters are selected, show selected values without underlines and their column headings in the foreground color; show other values and headings in default gray.
- Show parenthesized search text in default gray, with other search text in the foreground color.
- Search results update in place without moving the user to another route.
- Provide a clear empty-results state without adding helper copy.

## Viewer
Status: built.
- The Viewer fills the available page width and the item details appear below it. Center and fit the selected spread to the available width and height between the header and footer, capped at 300%.
- Show an optical-gray grid behind scans with known physical dimensions and a matching one-pixel outline behind the scan, without a divider above the details. Align each grid line to screen pixels independently so the grid keeps one optical-gray color without accumulating spacing errors during zoom. While panning, fade the grid over the scan at 25% opacity.
- Keep zoom, Brand, Year, Type, Size, and grid-square size in one row below the scan. Size each visible item to its content and distribute the space between items evenly, with the first and last aligned to the page margins. Allow content to wrap when needed. Zoom and grid-square size are bold and use gray, changing to white over scan areas up to 50% brightness and black over brighter areas when overlapping the scan. Before the first screen measurement, activating the zoom reading opens the measurement dialog; afterward it toggles between 100% and the opening fit.
- The details row's top padding matches the page margin and gallery tile gap.
- The first screen-measurement dialog provides a plain adjustable line and a thin foreground-colored card-width slider with a square thumb, using the existing colors, spacing and buttons. Once measured, the zoom reading toggles zoom instead of reopening the dialog.
- Do not show zoom controls or a separate back link.
- The header site name links back to the Explorer.
- Secondary information uses the small type token.
- When zooming above the opening view, slide both bars and the viewing-area outline together. Keep the zoom and grid-size readings in place. On zooming fully out, slide both bars back in. Hovering either edge or focusing the header also slides both in over the scan.
- Focused shared-source spreads show the source around the active area, dimmed outside it without darkening the grid through transparent areas; clicking outside all areas removes the dimming. Straighten the active area by rotating the Viewer, animating changes between areas unless reduced motion is requested. Areas have no visible outline; hovering another area adds a white overlay while a spread is focused, or a black overlay at 25% opacity when none is focused. Enclosed areas take priority over enclosing areas, and the focused area has no hover overlay. Keyboard focus remains outlined.

## Onboarder
Status: built.
- On the local-development `/upload` route only, place the Map toggle immediately after the `/upload` label. Keep it separate from the shared right-side header actions, and do not show it on other routes or public builds.
- Map mode keeps the existing toolbar, replacing its central filename field with three labeled controls for orientation, scans wide, and scans tall, without an outer border. Show the selected scans below as a numbered list with Up/Down ordering controls; retain one Topic, Brand, Year, Type, and Size row and hide saved scans and spread rows.
- Reuse existing Onboarder control, field, row, status, and viewer styling for Map mode. Keep its file count, order, and processing feedback readable without changing the normal upload toolbar or row styling.
- Place the PNG control first. After file selection, show one set of Topic, Brand, Year, Type and Size headings above a regular-weight item row. Adding spreads makes it a bold source row above regular-weight spread rows, with no dividers within the group and a plain-text Add spread control. A centered small-text status line shares the Add spread row, showing processing steps with elapsed time, errors, or why Process scan is unavailable. Show each calculated area size and the Viewer preview.
- The top toolbar matches the Explorer's control widths and search field, with Upload on the left, the non-selectable filename filling the middle field, and Process scan on the right. Upload starts white with black text, then becomes black with white text after file selection. Process scan stays black with default-gray text and stroke until a file and all required details are provided; then it becomes white with black text and a white stroke. The empty filename border is default gray. Only the selected-file Upload button changes on hover, becoming white with black text.
- During processing and preview, entry fields and header controls retain their normal appearance while unavailable. Once a single-item preview is ready, or every spread area is selected, Upload has green text and stroke and becomes available; pressing it changes Process scan to the white Confirm button. An X at the right of the filename field cancels a safe draft or preview.
- During processing, show the current step and elapsed time as plain status text in the Add spread row's status line; hide Retry tiles until a tile-creation error occurs.
- Keep the Upload header divider continuous across its columns. Use the foreground color except for the Size label and empty placeholder; underline the active row during area selection.
- Show the Size label and its empty placeholder in default gray because its value cannot be edited.
- Reuse the same tokens, shared components, and minimal white-and-black styling as the rest of the site.
- Give the scan preview the shared Viewer height so it remains visible within the Upload page.
- Before processing, show a compact Rotation (degrees) label and input in small (12px) text above a visual preview of the source, using the existing form and control styling. Fit the source within the preview without stretching it, with the Viewer's zoomable grid behind and over the scan. After processing, show the tiled preview, including selection controls when spread rows are present.
- Show spread-selection dotted outlines, drawn lines, and corner markers in blue, including when editing saved areas.
- In the preview, place zoom and grid-size readings over the bottom corners of the viewing area, using the Viewer's brightness rules. Do not show the scan-details footer.
- Show saved scans in default gray only when no file is selected, under default-gray Topic, Brand, Year, Type, and Size headings matching the Explorer list. Show each source in bold above its regular-weight child spreads, with no visible dividers within the group; hidden dividers reserve the same space as visible ones. In edit and deletion modes, the headings and their divider are foreground-colored. In deletion mode, the header Delete control and toolbar Delete label and stroke are red, selectable rows are white, and selected rows and their surrounding dividers are red, except that dividers inside a source group remain hidden. After the toolbar Delete is pressed, the confirmation button is white with black text.
- In edit mode, the header Edit control is underlined and saved rows are white with editable, single-line text. Underline the size buttons to indicate their areas can be edited. Selecting a row outside its text fields opens its source preview to edit its area. The toolbar's Save control uses a white label and stroke, and pressing it shows the same confirmation button as deletion.
- In Source mode, underline the header control and show selectable standalone scans and source rows in the foreground color. Underline the selected row. Upload and Process scan follow the normal toolbar styling, without a preview or confirmation.
