# Styles

## Rules
- All colors, spacing, type, line, and shape values come from the CSS variables in `src/styles/tokens.css`. Never hardcode these values.
- Reuse components in `src/components/` before creating a new one.
- Match the naming, file structure and patterns already in the repo.
- Update this file when a token or shared component is added or changed.

## Branding and content exclusions
- No logo, logotype, mascot, or generated brand identity. The site name is plain text.
- No taglines, slogans, marketing copy, or descriptive quips.
- No helper text, hints, tips, tooltips or explanatory captions unless requested. Labels are short and literal.
- Placeholder text only where needed, marked `TODO`.

## Visual direction
Minimal, high-contrast, in the spirit of Are.na: black and white surfaces, almost no decoration, the work is the content.

### Color
- Light mode uses a white background with black text and lines; dark mode uses `#0d0d0d` for the background and `#f2f2f2` for text and lines, including behind transparent scans. The default gray is `#bfbfbf` in light mode and `#404040` in dark mode, used for the subpage header's site name, Viewer readings, disabled states, and optional hairlines.
- The Viewer grid and its outline use optical gray `#d9d9d9` in light mode and `#262626` in dark mode. Use optical gray elsewhere only with user approval and a specific instruction.
- Hover and active states invert the current foreground and background or use an underline, except the menu button's text uses default gray while pressed and the Upload toolbar follows its own states below. No other color shifts.
- Keep a visible foreground-colored focus outline on interactive elements except text boxes, which have no focus outline.

### Type
- One sans-serif system font stack (Helvetica Neue, Helvetica, Arial). No web fonts.
- Four sizes only: small (12px), body (14px), heading (20px), and site name (24px). Use regular and medium weights, with bold reserved for the Viewer zoom and grid-size readings.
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
- Use a row of buttons with the selected one inverted for choices of four or fewer options. The header menu groups appearance and Upload actions.

### Gallery
- In two-, three-, and four-column views, square image tiles are borderless blocks with an even gap. In one-column view, the image uses the Viewer opening size. Images keep their original proportions without cropping. No footer, title, date, border, radius or shadow under or around an image.

### Viewer
- The scan fills the available page width, with the viewing readings and metadata below it.
- The viewing area follows the current background color, with a gray outline and a subtle gray grid behind scans of known physical size. While panning, the grid also fades over the scan at 25% opacity. Do not show zoom controls or a separate back link.
- In Measure Mode, keep the grid overlay visible and show a dashed selection box over the scan. The box is white when the average brightness inside it is up to 50%, black when brighter, and default gray when no scan is visible inside it. Show measurement and point-size readings between zoom and grid size in the footer instead of scan details.
- Zoom and pan use the scan's built-in pointer, wheel and touch gestures.
- Zoom, year, size, type and grid-square size are small text below the scan. Zoom and grid-square size are bold and use gray unless they overlap the scan, where they use white over areas up to 50% brightness and black over brighter areas.

### Header and nav
- The site name links to the Explorer. It is centered on the Explorer, item and Upload pages, with `/spreads`, `/spreads/scan-name` or `/upload` respectively on the left in the existing Upload-button style. On item pages, `/spreads` is also an Explorer link, uses the default gray, and underlines on hover; `/scan-name` uses the foreground color. Scan names are lowercase with spaces replaced by hyphens in the header only. Do not show separate Explorer or About navigation links.
- On other subpages, show the site name and slash in gray, followed by the current page name in the foreground color with spaces replaced by hyphens. Underline the site name when hovered using the same offset as Upload, without underlining the slash or page name.
- A text-only menu sits at top right. When open, its controls use black backgrounds and white text, reversing on hover; there is no screen overlay.
- Header top padding matches the 16px section gap and its own bottom padding is zero, except that the Viewer header always has matching bottom padding. The site-name link has no padding; header controls are vertically centered.


## Tokens

`src/styles/tokens.css` is the single source for interface colors and dimensions.

- **Color:** black and white, with semantic foreground and surface colors; default gray `#bfbfbf` in light mode and `#404040` in dark mode; optical gray `#d9d9d9` in light mode and `#262626` in dark mode for the Viewer grid and outline only unless otherwise approved and specified by the user.
- **Spacing:** a reset value and a 4, 8, 16, 24, and 48 pixel scale.
- **Type:** Helvetica Neue, Helvetica, Arial, with 12, 14, 20, and 24 pixel sizes; regular and medium weights, plus bold for Viewer zoom and grid-size readings.
- **Shape:** square corners, no shadows, one-pixel dividers, icon strokes, and visible focus outlines except on text boxes.
- **Layout:** shared page margin, compact control and icon sizes, and the Viewer height.
- **Motion:** the Viewer header, footer and viewing-area outline use a shared duration for slides; the panning grid overlay uses that duration for fades and a shared opacity.

Use token variables in component styles. Do not add one-off color, spacing, type, line, or shape values.

## Shared components

- **Icon:** shared inline SVG symbols for Explorer view, column and row controls, and Viewer zoom controls.
- **Button:** compact square control, with primary, quiet, and icon-only use.
- **Card:** unadorned linked item; gallery mode shows only its image.
- **PageLayout:** shared site header with a home-linked name and menu, main region.
- **ImageGrid:** linked scans in gallery or list mode; list mode shows evenly sized Title, Year, Size, Type, and Tags columns without thumbnails.
- **FormInput:** labeled text input for Onboarder fields.
- **DeepZoomViewer:** scan area with drag and wheel/touch zoom.

Keep component styles grouped by component in `src/styles/components.css`.

## Layout

- Use the same page margin for the header, main content, and footer on every route.
- Main content uses 16px top and bottom padding.
- Keep page headings available to screen readers but visually hidden.
- Keep the header and footer aligned with the main content.
- Give images priority and use a fluid gallery grid with user-selectable columns.
- In list view, show title, year, size, type, and tags without thumbnails. All values use regular-weight small text; row-size controls change row height without changing text size.
- The smallest Explorer list row matches the Upload field height; the remaining row sizes use the former small, medium, and large heights.
- Allow content to wrap without horizontal scrolling.
- Hide the page scrollbar on every route while keeping scrolling available.
- Keep controls and links keyboard accessible with a visible foreground-colored focus outline, except on text boxes.
- On the item Viewer, the canvas extends to all four browser edges.

## Explorer

- Keep the view toggle on the left, the search in the middle, and the size controls on the right in one compact row above the results.
- Use accessible labels on icon buttons without visible control labels.
- Gallery images have no footer, border, radius, or shadow, and retain their original aspect ratios without cropping.
- Keep list rows compact and scannable, with hairline dividers only.
- Search results update in place without moving the user to another route.
- Provide a clear empty-results state without adding helper copy.

## Viewer
Status: built.
- The scan fills the available page width and the item details appear below it.
- Show a subtle gray grid behind scans with known physical dimensions and a matching one-pixel outline behind the scan, without a divider above the details. While panning, fade the grid over the scan at 25% opacity.
- Keep zoom, year, dimensions, type, and grid-square size in one row below the scan. Size each visible item to its content and distribute the space between items evenly, with the first and last aligned to the page margins. Allow content to wrap when needed. Zoom and grid-square size are bold and use gray, changing to white over scan areas up to 50% brightness and black over brighter areas when overlapping the scan.
- The details row's top padding matches the page margin and gallery tile gap.
- Do not show zoom controls or a separate back link.
- The header site name links back to the Explorer.
- Secondary information uses the small type token.
- When zooming above the opening view, slide both bars and the viewing-area outline together. Keep the zoom and grid-size readings in place. On zooming fully out, slide both bars back in. Hovering either edge or focusing the header also slides both in over the scan.

## Onboarder
Status: built.
- Place the PNG control first, then the name, year, size, type and tags in an Explorer-inspired row with hairline dividers. Stack the fields on narrow screens. Show calculated size after processing, followed by the Viewer preview.
- The top toolbar matches the Explorer's control widths and search field, with Upload on the left, the non-selectable filename in the middle, and Process scan on the right. Upload starts white with black text, then becomes black with white text after file selection. Process scan stays black with default-gray text and stroke until a file and all required details are provided; then it becomes white with black text and a white stroke. The empty filename border is default gray. Only the selected-file Upload button changes on hover, becoming white with black text.
- Keep the Upload table's header divider continuous across its columns. Before file selection, show the table's text and dividers in default gray; after selection, use the foreground color except for the Size label and empty placeholder.
- Show the Size label and its empty placeholder in default gray because its value cannot be edited.
- Reuse the same tokens, shared components, and minimal white-and-black styling as the rest of the site.
