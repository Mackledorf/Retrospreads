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
[Filled in from docs/DESIGN.md during Prompt 1.]

## Shared components
[Filled in from docs/DESIGN.md during Prompt 1.]

## Layout
[Filled in from docs/DESIGN.md during Prompt 1.]

## Viewer
Status: planned.
- The viewing area uses a neutral, dark or mid-gray surface token so scan colors read accurately.
- Controls (zoom, fit) are small and sit over a corner of the viewing area or just below it.
- Secondary information uses the smaller type tokens.

## Onboarder
Status: planned.
- A single column form with the upload area first, then the fields, then the preview. Same tokens and shared components as the rest of the site.
- Progress and error states use the existing text and color tokens. No new decorative elements.
