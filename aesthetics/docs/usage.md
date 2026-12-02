# Using Cloudlight

## Load the foundations

Load `tokens.css` before `components.css`. Copy the files and `fonts/` together, preserving their relative paths, or import them from a shared package when the repository introduces one. The font URLs resolve relative to `tokens.css`.

```html
<link rel="stylesheet" href="/aesthetics/tokens.css" />
<link rel="stylesheet" href="/aesthetics/components.css" />

<button class="k-button">Connect</button>
<button class="k-button k-button--secondary">Cancel</button>
```

For a React application, import these CSS files in that order from the application entry and use `className` for the same classes. `components.css` includes global box sizing, body, heading, link, focus, selection, and code styles. Review those base rules when adopting it in an existing app. Import only `tokens.css` when mapping an existing component library to Kumori's semantics.

Do not ship `preview.css`, `preview.js`, or `.impeccable/` with product applications. Components supply appearance; the consuming application owns behavior, validation, permissions, and lifecycle.

## Choose a theme

Light is the default. Set `data-theme="dark"` on the root `<html>` element to enable the dark semantic palette; set `data-theme="light"` or remove the attribute to use light. No second stylesheet or component variants are needed.

```js
document.documentElement.dataset.theme = "dark";
```

The product application owns preference storage and any system-theme integration. Set the attribute before the first paint when restoring a preference. Native form controls follow the theme through `color-scheme`. See [the dark palette](../DESIGN-dark.md) for resolved values.

The reference's `preview-theme.js` restores its own optional preference before styles load, updates the theme-color metadata and palette labels, and wires the keyboard-accessible toggle. Its URL parameter overrides the saved preference for that visit; pressing the toggle saves the explicit choice. Storage failure leaves theme switching functional for the current visit. Do not ship this preview controller with product applications.

## Pick a semantic role

Use semantic variables in components. Primitive ramps are for deliberate palette work and data visualization.

| Role           | Token                    | Use                                                      |
| -------------- | ------------------------ | -------------------------------------------------------- |
| Canvas         | `--color-canvas`         | Pale gray application ground                             |
| Surface        | `--color-surface`        | Near-white work areas                                    |
| Raised surface | `--color-surface-raised` | Inputs and floating content                              |
| Secondary      | `--color-secondary`      | Gray supporting controls                                 |
| Primary        | `--color-primary`        | Main action; white text                                  |
| Accent         | `--color-accent`         | Bright Miku-inspired teal; dark teal text                |
| Positive       | `--color-success-soft`   | Teal tint with an explicit positive label and check icon |
| Warning        | `--color-warning-soft`   | Neru-inspired yellow tint; dark ochre text               |
| Error          | `--color-error-soft`     | Teto-inspired raspberry tint; deep raspberry text        |
| Destructive    | `--color-error`          | Destructive action; white text                           |

Pair primary with `--color-on-primary`, bright accent with `--color-on-accent`, soft accent with `--color-on-accent-soft`, secondary with `--color-on-secondary`, and soft state surfaces with the matching `--color-on-*`. A filled destructive button uses `--color-on-error-fill`; `--color-on-error` belongs on the soft error surface. These pairs adapt together: dark mode uses bright button fills with dark labels and dark notices with light text.

The bright teal, yellow, and rose swatches are character-inspired interpretations, not official character specifications. Yellow and rose keep their state meanings in app screens and on the landing page. Avoid using them as random decoration next to alerts. Avoid white text on the bright accent colors. The table describes light mode; in dark mode the same semantic roles resolve to the companion palette.

Use `--color-input-border` for control boundaries; the lighter `--color-border` is a structural divider. Body text belongs on the canvas and neutral surfaces, not arbitrarily on every primitive swatch. Don't use low-contrast gray primitives as text colors.

## Reusable components

| Component | Classes                                                    | Behavior to supply                                               |
| --------- | ---------------------------------------------------------- | ---------------------------------------------------------------- |
| Button    | `k-button`; `k-button--secondary`, `--quiet`, `--danger`   | Native button semantics, disabled state, action                  |
| Field     | `k-field`, `k-label`, `k-input`, `k-help`, `k-field-error` | Label association, descriptions, validation                      |
| Select    | `k-select`                                                 | Native select and explicit label                                 |
| Checkbox  | `k-checkbox` on label                                      | Native checkbox and checked state                                |
| Badge     | `k-badge`; `--success`, `--warning`, `--error`             | Explicit text; an icon for meaningful status                     |
| Notice    | `k-notice`; `--warning`, `--error`                         | Message, recovery, live region only when dynamic                 |
| Panel     | `k-panel`                                                  | Semantic grouping; avoid nested panels                           |
| Tabs      | `k-tablist`, `k-tab`                                       | ARIA roles, selected state, roving tabindex, arrow/Home/End keys |

```html
<div class="k-field">
  <label class="k-label" for="computer-name">Computer name</label>
  <input
    class="k-input"
    id="computer-name"
    aria-invalid="true"
    aria-describedby="computer-name-error"
  />
  <p class="k-field-error" id="computer-name-error">
    Enter a name so you can identify this computer.
  </p>
</div>
```

`k-icon` expects a 24 × 24 SVG viewBox, a 1.75 stroke, and rounded caps and joins. Use a consistent vector icon library or the geometric symbols in the preview. Decorative icons need `aria-hidden="true"`; icon-only buttons need an accessible name. No icon font or emoji is required.

## Adapt the same system to each context

| Context          | Typography and space                                         | Priorities                                                                                                                                                 |
| ---------------- | ------------------------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Front desk       | 24–32px headings, 16px body, 24–32px work-area padding       | Resource names, availability, one main action per task                                                                                                     |
| Streaming client | Compact Manrope controls, 24px headings in settings          | Video owns the viewport. Controls recede until needed; warnings remain legible. A dark video frame is media content, not a dark app theme.                 |
| Landing page     | Nunito display up to 72px, body 16–18px, larger section gaps | Explain self-hosted streaming with real product evidence; use the same primary action and state semantics. Actual composition and copy remain future work. |

Use a 4px spacing rhythm. Related controls use 8–12px gaps; groups use 24–32px; sections use 48–64px. Controls are at least 44px high, with 10px corners. Panels use 16px corners. Pills belong to compact badges, not every container.

The preview stacks at 760px and reduces its navigation rail at 1100px. These are reference breakpoints, not a required layout for every product surface. Choose breakpoints by content; retain labels and actions at 320px wide and under text zoom. Long names must wrap or truncate with an accessible full name.

## Accessibility and states

- Normal text and placeholders need at least 4.5:1 contrast; large text and meaningful control boundaries need at least 3:1. Check real foreground/background combinations, including hover and focus.
- Use the 3px focus outline with a 3px offset. Don't remove it or clip it inside scrolling containers.
- Keep explicit labels for inputs and icons plus words for status. Teal positive states must say “Ready” or “Connected”; color alone cannot distinguish them from actions.
- Loading buttons keep a named action and `aria-busy="true"`; prevent duplicate submission. Announce completion in a polite status region. Disabled controls must have a nearby explanation when the reason is unclear.
- Error copy names what failed and a concrete recovery. Form errors use `aria-invalid` and `aria-describedby`; put focus on the first invalid field on submit.
- Keyboard tabs use one tab stop and arrow, Home, and End navigation. Show the selected state beyond hue alone through the selected surface.
- The 120ms and 200ms transitions are for state feedback. The preview's 280ms connection reveal is the sole authored entrance; content is visible by default. Honor reduced motion, which zeroes token durations and removes the reveal.
- Use tabular numerals for changing measurements. Reserve monospace for code, tokens, and raw diagnostics.

## Font sources

[Nunito](https://fonts.google.com/specimen/Nunito) provides soft, rounded headings at weight 800. [Manrope](https://fonts.google.com/specimen/Manrope) provides body text at 450 and labels at 650. The local files came from the [Google Fonts Nunito directory](https://github.com/google/fonts/tree/main/ofl/nunito) and [Manrope directory](https://github.com/google/fonts/tree/main/ofl/manrope); their unmodified license files are alongside them in `fonts/`. Both are variable upright faces; do not depend on synthetic italics for hierarchy.
