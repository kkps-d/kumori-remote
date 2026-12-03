# Using Cirrus

## Load the system

Load tokens before components. Preserve `fonts/` beside `tokens.css` so the self-hosted font URLs resolve correctly.

```html
<html data-theme="light">
  <head>
    <link rel="stylesheet" href="/aesthetics/tokens.css" />
    <link rel="stylesheet" href="/aesthetics/components.css" />
  </head>
</html>
```

React applications can import those CSS files in the same order and use the same classes through `className`. The component file includes global box sizing, body, heading, link, focus, selection, and code styles. Review these base rules when adopting an existing application. Load only `tokens.css` when mapping an existing component library to Cirrus.

Do not ship `preview.css`, `preview.js`, or `preview-theme.js` as application behavior. The consuming application owns resources, permissions, validation, connection lifecycle, and theme policy.

## Typography

| Role                | Token                                | Face and weight |
| ------------------- | ------------------------------------ | --------------- |
| Major headings      | `--font-heading`, `--weight-heading` | Fredoka 500     |
| Body                | `--font-body`, `--weight-body`       | Manrope 450     |
| Labels and controls | `--font-body`, `--weight-label`      | Manrope 650     |
| Kumori wordmark     | `--font-logo`, `--weight-logo`       | DynaPuff 500    |

Use DynaPuff only for the wordmark. Preserve Cirrus's Fredoka heading voice and Manrope operation. The reusable `.app-brand` pattern applies the wordmark role; its cloud SVG is the reference symbol.

## Theme and color roles

Light is the default. Set `data-theme="dark"` on `<html>` to enable the graphite palette. Restore the chosen attribute before first paint. Native controls follow `color-scheme`. A product may implement system-theme preference separately; the reference uses an explicit toggle and optional browser storage.

| Surface or action      | Foreground pair          |
| ---------------------- | ------------------------ |
| `--color-primary`      | `--color-on-primary`     |
| `--color-secondary`    | `--color-on-secondary`   |
| `--color-accent`       | `--color-on-accent`      |
| `--color-accent-soft`  | `--color-on-accent-soft` |
| `--color-warning-soft` | `--color-on-warning`     |
| `--color-error-soft`   | `--color-on-error`       |
| Filled `--color-error` | `--color-on-error-fill`  |

Use semantic variables in components. Teal supports action and explicitly labeled positive states. Yellow warns; raspberry explains failures or destructive actions. The bright character-inspired swatches are interpretations rather than official character specifications. Text and icons carry status independently of hue.

Use `--color-input-border` for control boundaries and the lighter `--color-border` for structural dividers. Keep body and supporting text on their intended neutral surfaces; primitive ramps are not interchangeable foreground/background pairs.

## Components and layout

The `k-` button, field, select, checkbox, badge, notice, panel, and tab classes form the primitives. Primary, secondary, quiet, and danger buttons share 48px minimum height and 12px corners. Panels use 16px corners; pills belong to compact badges.

Cirrus's front desk separates a selected source from a searchable library in an open 1.15:0.85 grid. At 760px, split layouts stack. Interior padding reduces from 40px to 20px, then to 16px at 440px. Narrow button and notice padding is capped to preserve readable enlarged text. The streaming context keeps media prominent; the landing study uses a larger Fredoka display scale with the same wordmark and controls.

`.resource-choice` is a native button with pressed state. The source-to-browser `.connection-route` appears in the streaming example; it stacks vertically on narrow screens. Its connecting line is the only authored motion and becomes static for reduced motion.

## Accessibility and behavior

- Keep the 3px focus outline and 3px offset visible.
- Normal text and placeholders require 4.5:1 contrast; large text and meaningful control boundaries require 3:1.
- Pair input errors with a label, `aria-invalid`, and `aria-describedby`; focus the first invalid input on submission.
- Context tabs use roving tabindex and arrow, Home, and End navigation. The reference preserves search focus and caret while results change.
- Loading actions prevent duplicate activation and expose busy state. A persistent status region announces changes and recovery.
- An unavailable source explains why connection is disabled. Error text names the problem and a recovery action.
- Honor reduced motion and use tabular numerals for changing measurements. Reserve monospace for code and raw technical values.

The reference's form, connection, audio, settings, and recovery flows are simulated. Production applications implement these behaviors against their own services.
