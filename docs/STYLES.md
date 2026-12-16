# Styles

## Rules
- All colors, spacing, font sizes, radii and shadows come from the CSS variables in `src/styles/tokens.css`. Never hardcode these values.
- Reuse components in `src/components/` before creating a new one.
- Match the naming, file structure and patterns already in the repo.
- Update this file when a token or shared component is added or changed.

## Branding and content exclusions
- No logo, logotype, mascot, or generated brand identity. The site name is plain text.
- No taglines, slogans, marketing copy, or descriptive quips.
- No helper text, hints, tips, tooltips or explanatory captions unless requested. Labels are short and literal.
- Placeholder text only where needed, marked `TODO`.
- Neutral, restrained visual style that puts the images first.

## Tokens

`src/styles/tokens.css` is the single source for interface colors and dimensions.

- **Color:** paper-like canvas, white surface, a muted secondary surface, dark ink, muted ink, a soft border, and one muted rust accent.
- **Spacing:** a consistent scale from `--space-0` through `--space-8`.
- **Type:** a system sans-serif family with named size, line-height, and weight variables.
- **Radii:** small, medium, and large corners.
- **Shadows:** a restrained card shadow.
- **Viewer:** a neutral dark surface plus height tokens for the zoomable scan area.

Use variables in component styles; don't add one-off color, spacing, font-size, radius, or shadow values.

## Shared components

- **Button:** compact button for actions, with primary and quiet variants.
- **Card:** light, bordered surface for a scan preview.
- **PageLayout:** shared site header, plain-text name, navigation, main region, and footer.
- **ImageGrid:** responsive collection of linked scan cards, supporting gallery and list layouts.
- **FormInput:** labeled text input for forms and Explorer tag search.
- **DeepZoomViewer:** scan surface with drag, wheel/touch zoom, zoom buttons, and reset control.

Keep component styles grouped by component in `src/styles/components.css`.

## Layout

- Center the page with a readable maximum width and flexible side padding.
- Keep the header and footer aligned with the main content.
- Give images priority and use a fluid gallery grid with user-selectable columns.
- In list view, keep each scan beside its title and date; row size controls adjust thumbnail and text size.
- Keep page spacing consistent through tokens and allow content to wrap without horizontal scrolling.
- Keep controls and links keyboard accessible with visible focus styles.

## Explorer

- Keep view, gallery-column, and list-row-size controls together above the results.
- Use the same image-first card surfaces in both views; list rows remain compact and scannable.
- Search results update in place without moving the user to another route.
- Provide a clear empty-results state without adding helper copy.

## Viewer
Status: built.
- The viewing area uses a neutral, dark or mid-gray surface token so scan colors read accurately.
- Controls (zoom, reset) are small and sit just below the viewing area.
- Secondary information uses the smaller type tokens.

## Onboarder
Status: built.
- A single column form with the upload area first, then the fields, then the preview. Same tokens and shared components as the rest of the site.
- Progress and error states use the existing text and color tokens. No new decorative elements.
