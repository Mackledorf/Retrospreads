# Design system

## Tokens

`src/styles/tokens.css` is the single source for the interface palette and dimensions.

- **Color:** paper-like canvas, white surface, a quiet secondary surface, dark ink, muted ink, a soft border, and one muted rust accent.
- **Spacing:** a compact, consistent scale from `--space-1` through `--space-8`.
- **Type:** a system sans-serif family with named size and line-height variables.
- **Radii:** small, medium, and large corners.
- **Shadows:** a restrained surface shadow for cards.

Use the variables in component styles; don't add one-off color, spacing, font-size, radius, or shadow values.

## Shared components

- **Button:** a compact button for actions, with primary and quiet variants.
- **Card:** a light, bordered surface for one scan preview.
- **PageLayout:** shared site header, plain-text name, navigation, main region, and footer.
- **ImageGrid:** responsive collection of linked scan cards.
- **FormInput:** labeled text input for future forms; it does not add a form or search feature by itself.

Keep component styles grouped by component in `src/styles/components.css`.

## Layout rules

- Keep the page centered with a readable maximum width and flexible side padding.
- Use a narrow header and footer aligned with the main content.
- Show scans before metadata; use a fluid grid that reduces columns on narrower screens.
- Keep page spacing consistent through tokens, and allow content to wrap without horizontal scrolling.
- Keep controls and links keyboard accessible with visible focus styles.
