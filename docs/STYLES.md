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
- Two colors only: white background, black text and lines. No accent color, no grays except one light gray for disabled states and hairlines if truly needed.
- Hover and active states use inversion (black background, white text) or an underline. No color shifts.
- Keep a visible black focus outline on every interactive element.

### Type
- One sans-serif system font stack (Helvetica Neue, Helvetica, Arial). No web fonts.
- Three sizes only: small (12px), body (14px), heading (20px). Two weights: regular and medium.
- Page titles use heading size. Everything else is body or small. No letter-spacing tricks, no uppercase labels.

### Spacing
- One spacing scale in tokens (4, 8, 16, 24, 48). Use the same page margin and the same gap between sections on every page.
- Controls are compact: one row, single line height, 8px padding.

### Shape
- No border radius, no shadows, no borders around images or cards.
- Hairlines (1px black) are allowed only as dividers between list rows or sections.

### Controls
- Icon-only buttons for the gallery/list switch and the column and row size controls. Each has an accessible label that is not shown on screen.
- The search bar is a single compact line with a plain placeholder: "Search".
- No dropdowns for choices of four or fewer options. Use a row of icon buttons with the selected one inverted.

### Gallery
- Images are borderless blocks on the white page with an even gap. No footer, title, date, border, radius or shadow under or around an image.

### Viewer
- The viewing area is white, the same as the page. Zoom and reset controls are small icon buttons over a corner of the viewing area, visible without scrolling.
- "Back" is a plain text link, not a button.
- Title, date, description and tags are small text beside or below the scan.


## Tokens

`src/styles/tokens.css` is the single source for interface colors and dimensions.

- **Color:** black and white, plus one light gray reserved for disabled controls and optional hairlines.
- **Spacing:** a reset value and a 4, 8, 16, 24, and 48 pixel scale.
- **Type:** Helvetica Neue, Helvetica, Arial, with 12, 14, and 20 pixel sizes and regular or medium weight.
- **Shape:** square corners, no shadows, one-pixel dividers, icon strokes, and a visible black focus outline.
- **Layout:** shared page margin, compact control and icon sizes, and the Viewer height.

Use token variables in component styles. Do not add one-off color, spacing, type, line, or shape values.

## Shared components

- **Icon:** shared inline SVG symbols for Explorer view, column and row controls, and Viewer zoom controls.
- **Button:** compact square control, with primary, quiet, and icon-only use.
- **Card:** unadorned linked item; gallery mode shows only its image.
- **PageLayout:** shared site header, plain-text name, navigation, main region, and footer.
- **ImageGrid:** linked scans in gallery or list mode; only list mode shows title and date.
- **FormInput:** labeled text input for Onboarder fields.
- **DeepZoomViewer:** white scan area with drag, wheel/touch zoom, and icon buttons over its upper corner.

Keep component styles grouped by component in `src/styles/components.css`.

## Layout

- Use the same page margin for the header, main content, and footer on every route.
- Use consistent page-title size and section spacing throughout the site.
- Keep the header and footer aligned with the main content.
- Give images priority and use a fluid gallery grid with user-selectable columns.
- In list view, keep each scan beside its title and date; row size controls adjust thumbnails, spacing, and text size.
- Allow content to wrap without horizontal scrolling.
- Keep controls and links keyboard accessible with a visible black focus outline.

## Explorer

- Keep the search and icon-button groups together in one compact row above the results.
- Use accessible labels on icon buttons without visible control labels.
- Gallery images have no footer, border, radius, or shadow.
- Keep list rows compact and scannable, with hairline dividers only.
- Search results update in place without moving the user to another route.
- Provide a clear empty-results state without adding helper copy.

## Viewer
Status: built.
- The viewing area is white and matches the page.
- Small icon controls (zoom, reset) overlay a corner of the viewing area.
- Back is a small, plain text link.
- Secondary information uses the small type token.

## Onboarder
Status: built.
- A single-column form with the upload area first, then the fields, then the preview.
- Reuse the same tokens, shared components, and minimal white-and-black styling as the rest of the site.
