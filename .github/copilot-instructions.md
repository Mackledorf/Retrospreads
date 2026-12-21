# Project instructions

## Project
Web archive for digitized media: scanned prints, with metadata, browsing, search, a viewer, and an onboarding flow for adding items. The user is new to web development, so keep the structure conventional and the code readable.

### Desktop browsers
Retrospreads is being built for desktop and laptop web browsers only. Mobile verification is not required.

## Stack
Vite + React + TypeScript. Plain CSS with CSS variables (no CSS framework unless I request one). npm. Do not add new dependencies without asking.

Approved dependencies: react-router-dom.

## Reference documents
Read the relevant document before making a change in its area, and update it when the change adds or alters a lasting rule.
- `docs/STYLES.md`: any visual or UI change (colors, spacing, typography, components, layout, branding and content exclusions).
- `docs/FUNCTIONALITY.md`: any change to routes, data, features, or page behavior.
Do not load a document that is unrelated to the task. If a task spans both areas, read both.
If a request conflicts with a document, say so in one line and ask which should win.
Sections marked "Status: planned" are for reference only. Build only the section the request names. Do not stub or scaffold planned sections.

## Scope rules
- Do what was asked, nothing adjacent. Mention optional improvements in one line at the end instead of implementing them.
- If a request is ambiguous in a way that changes the outcome, ask one short question before editing. Otherwise make the simplest reasonable choice and state it in one line.
- Prefer editing existing files and components over creating new ones.
- Do not refactor, rename, or reformat code unrelated to the request.

## Git
- Never commit, push, branch, reset, or revert on your own. I handle Git.
- Keep each change small and in as few files as possible, so it is easy to review and undo.

## Output
- Be brief. List files changed and a one-line reason for each.
- Do not paste full files back in chat.
- Do not create extra docs, READMEs or summaries unless asked.

## Browser and preview
- Keep at most one integrated browser window open at any time. Reuse the existing one by refreshing or navigating it.
- Close any extra browser window or tab before opening a new one.
- Open the browser only when a visual check is needed, not after every edit.
- Always test in the integrated browser at a laptop-sized viewport of 1366 × 768 pixels.

## Asking me questions
- I am not a web developer. When you need a decision, explain the options as you would to a non-developer.
- Describe what I will see and what the site will do under each option. Do not name techniques, libraries or patterns without saying what they do for me.
- Do not use jargon labels such as "SPA", "SSR", "hydration", "debounce" or "memoization" as the way to tell the options apart. If a technical term is unavoidable, add a plain-language explanation in the same sentence.
- Offer two or three options at most. For each, give the visible result, the effect on how the site behaves, and the effort or risk in plain terms.
- Say which option you recommend and why, in one sentence.
- Ask one question at a time, and only when the answer changes the outcome. If the choice is minor, pick the simplest option and tell me in one line.
