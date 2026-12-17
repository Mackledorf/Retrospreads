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
Minimal, high-contrast, in the spirit of Are.na: white and black only, almost no decoration, the work is the content.

### Color
- White background and black text and lines. The default gray is `#bfbfbf`, used for the subpage header's site name, Viewer readings, disabled states, and optional hairlines.
- The Viewer grid and its outline use optical gray `#d9d9d9`, 10 percentage points lighter than the default gray. Use optical gray elsewhere only with user approval and a specific instruction.
- Hover and active states use inversion (black background, white text) or an underline. No color shifts.
- Keep a visible black focus outline on interactive elements. The Explorer search field keeps its single 1px border and has no additional focus outline.

### Type
- One sans-serif system font stack (Helvetica Neue, Helvetica, Arial). No web fonts.
- Four sizes only: small (12px), body (14px), heading (20px), and site name (24px). Two weights: regular and medium.
- The site name in the header uses 24px, medium weight, with a line height equal to the control height. Page headings remain available to screen readers but are hidden visually.

### Spacing
- One spacing scale in tokens (4, 8, 16, 24, 48). Use the same page margin and the same gap between sections on every page.
- Controls are compact: one row, single line height, 8px padding.

### Shape
- No border radius, no shadows, no borders around images or cards.
- 1px black strokes are allowed only on controls: the search bar, and one stroke around each group of related buttons (for example gallery/list, or the four column options). Individual buttons inside a group have no stroke of their own. The selected button in a group is inverted (black with white icon).
- The search bar and every button group share the same height and the same stroke weight.
- Normalize native Safari/WebKit search-field styling so the search bar keeps its square, single-stroke appearance.
- Hairlines (1px black) are also allowed as dividers between list rows.

### Controls
- Icon-only buttons for the gallery/list switch and the column and row size controls. Each has an accessible label that is not shown on screen.
- The search bar is a single compact line with a plain placeholder: "Search".
- No dropdowns for choices of four or fewer options. Use a row of icon buttons with the selected one inverted.

### Gallery
- Square image tiles are borderless blocks on the white page with an even gap. Images keep their original proportions inside each tile without cropping. No footer, title, date, border, radius or shadow under or around an image.

### Viewer
- The scan fills the available page width, with the viewing readings and metadata below it.
- The viewing area is white, with a gray outline and a subtle gray grid behind scans of known physical size. Both sit behind the scan. Do not show zoom controls or a separate back link.
- Zoom and pan use the scan's built-in pointer, wheel and touch gestures.
- Zoom, year, size, type, tags and grid-square size are small text below the scan. Zoom and grid-square size use gray.

### Header and nav
- The site name sits at top left and links to the Explorer. Do not show separate Explorer or About navigation links.
- On subpages, show the site name and slash in gray, followed by the current page name in black with spaces replaced by hyphens. Underline the site name when hovered using the same offset as Upload, without underlining the slash or page name.
- A single unbordered "Upload" button sits at top right. On hover, underline its text without changing its colors.
- Header top padding matches the 16px section gap and its own bottom padding is zero. The site-name link has no padding; Upload has 4px vertical and 8px horizontal padding to match its 32px height. Both are vertically centered.


## Tokens

`src/styles/tokens.css` is the single source for interface colors and dimensions.

- **Color:** black, white, default gray `#bfbfbf`, and optical gray `#d9d9d9` for the Viewer grid and outline only unless otherwise approved and specified by the user.
- **Spacing:** a reset value and a 4, 8, 16, 24, and 48 pixel scale.
- **Type:** Helvetica Neue, Helvetica, Arial, with 12, 14, 20, and 24 pixel sizes and regular or medium weight.
- **Shape:** square corners, no shadows, one-pixel dividers, icon strokes, and visible focus outlines except for the single-stroke Explorer search field.
- **Layout:** shared page margin, compact control and icon sizes, and the Viewer height.

Use token variables in component styles. Do not add one-off color, spacing, type, line, or shape values.

## Shared components

- **Icon:** shared inline SVG symbols for Explorer view, column and row controls, and Viewer zoom controls.
- **Button:** compact square control, with primary, quiet, and icon-only use.
- **Card:** unadorned linked item; gallery mode shows only its image.
- **PageLayout:** shared site header with a home-linked name and Upload link, main region.
- **ImageGrid:** linked scans in gallery or list mode; list mode shows a thumbnail and evenly sized Title, Year, Size, Type, and Tags columns.
- **FormInput:** labeled text input for Onboarder fields.
- **DeepZoomViewer:** white scan area with drag, wheel/touch zoom, and icon buttons over its upper corner.

Keep component styles grouped by component in `src/styles/components.css`.

## Layout

- Use the same page margin for the header, main content, and footer on every route.
- Main content uses 16px top and bottom padding.
- Keep page headings available to screen readers but visually hidden.
- Keep the header and footer aligned with the main content.
- Give images priority and use a fluid gallery grid with user-selectable columns.
- In list view, keep each scan beside its title, year, size, type, and tags; row size controls adjust thumbnails, spacing, and secondary text size. Titles use the small type size.
- Allow content to wrap without horizontal scrolling.
- Keep controls and links keyboard accessible with a visible black focus outline.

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
- Show a subtle gray grid behind scans with known physical dimensions and a matching one-pixel outline behind the scan, without a divider above the details.
- Keep zoom, year, dimensions, type, comma-separated tags, and grid-square size in one row below the scan. Size each visible item to its content and distribute the space between items evenly, with the first and last aligned to the page margins. Allow content to wrap when needed. Zoom and grid-square size use gray.
- The details row's top padding matches the page margin and gallery tile gap.
- Do not show zoom controls or a separate back link.
- The header site name links back to the Explorer.
- Secondary information uses the small type token.

## Onboarder
Status: built.
- A single-column form with the upload area first, then the fields, then the preview.
- Reuse the same tokens, shared components, and minimal white-and-black styling as the rest of the site.
