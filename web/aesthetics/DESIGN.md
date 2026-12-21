---
name: Kumori Cirrus
description: Neutral gray planes, Fjord blue actions, raised surface cards, and artwork-aware headers.
colors:
  canvas: "#f3f3f3"
  surface: "#f3f3f3"
  surface-raised: "#ffffff"
  surface-muted: "#e7e7e7"
  text: "#293b45"
  text-secondary: "#596166"
  text-muted: "#596166"
  border: "#c7c7c7"
  input-border: "#808080"
  primary: "#1b6877"
  primary-hover: "#124f5d"
  primary-active: "#103e49"
  on-primary: "#ffffff"
  accent: "#1b6877"
  accent-soft: "#193e50"
  on-accent: "#143e4b"
  on-accent-soft: "#f0f7fb"
  secondary: "#e2e2e2"
  secondary-hover: "#d2d2d2"
  on-secondary: "#394550"
  warning: "#eed286"
  warning-soft: "#fbf1d3"
  on-warning: "#60460c"
  error: "#ad3540"
  error-hover: "#8f2731"
  error-active: "#74212b"
  on-error-fill: "#ffffff"
  error-soft: "#f9e8e8"
  on-error: "#8d2530"
  success-soft: "#e2e2e2"
  on-success: "#394550"
  status-running: "#145369"
  on-status-running: "#e6f7fc"
  status-running-dot: "#4ade80"
  status-starting: "#78550d"
  on-status-starting: "#fef9c3"
  status-starting-dot: "#facc15"
  status-stopping: "#7f1d1d"
  on-status-stopping: "#fee2e2"
  status-stopping-dot: "#f87171"
  status-unavailable: "rgb(18 26 30 / 82%)"
  on-status-unavailable: "#e5ecef"
  overlay-surface: "rgb(18 26 30 / 56%)"
  overlay-surface-hover: "rgb(18 26 30 / 78%)"
  overlay-border: "rgb(255 255 255 / 16%)"
  overlay-text: "#f4f7f8"
  overlay-text-muted: "rgb(244 247 248 / 72%)"
  focus: "#1b6877"
  selection: "#cde5ed"
  disabled: "#e2e2e2"
  on-disabled: "#596166"
  brand: "#193e50"
  heading: "#193e50"
  icon: "#1b6877"
  selected-border: "#193e50"
  reference: "#f3f3f3"
typography:
  logo:
    fontFamily: '"DynaPuff", "Manrope", system-ui, sans-serif'
    fontSize: "1.5rem"
    fontWeight: 500
    lineHeight: 1.6
    letterSpacing: "-0.03em"
  display:
    fontFamily: '"Fredoka", "Manrope", system-ui, sans-serif'
    fontSize: "clamp(2.4rem, 4.8vw, 3.8rem)"
    fontWeight: 500
    lineHeight: 1.1
    letterSpacing: "-0.025em"
  headline:
    fontFamily: '"Fredoka", "Manrope", system-ui, sans-serif'
    fontSize: "clamp(2.2rem, 4vw, 3rem)"
    fontWeight: 500
    lineHeight: 1.15
    letterSpacing: "-0.025em"
  section:
    fontFamily: '"Fredoka", "Manrope", system-ui, sans-serif'
    fontSize: "1.35rem"
    fontWeight: 500
    lineHeight: 1.25
  title:
    fontFamily: '"Manrope", system-ui, sans-serif'
    fontSize: "1rem"
    fontWeight: 650
    lineHeight: 1.4
  body:
    fontFamily: '"Manrope", system-ui, sans-serif'
    fontSize: "1rem"
    fontWeight: 450
    lineHeight: 1.6
  label:
    fontFamily: '"Manrope", system-ui, sans-serif'
    fontSize: "0.875rem"
    fontWeight: 650
    lineHeight: 1.4
  eyebrow:
    fontFamily: '"Manrope", system-ui, sans-serif'
    fontSize: "0.75rem"
    fontWeight: 700
    lineHeight: 1.4
    letterSpacing: "0.08em"
    textTransform: "uppercase"
  caption:
    fontFamily: '"Manrope", system-ui, sans-serif'
    fontSize: "0.75rem"
    fontWeight: 650
    lineHeight: 1.5
rounded:
  sm: "0.375rem"
  control-compact: "0.5rem"
  control: "0.75rem"
  panel: "1rem"
  card: "1.25rem"
  pill: "999px"
spacing:
  "1": "0.25rem"
  "2": "0.5rem"
  "3": "0.75rem"
  "4": "1rem"
  "5": "1.25rem"
  "6": "1.5rem"
  "8": "2rem"
  "10": "2.5rem"
components:
  button-primary:
    backgroundColor: "{colors.primary}"
    textColor: "{colors.on-primary}"
    typography: "{typography.label}"
    rounded: "{rounded.control}"
    padding: "0.5rem 1.25rem"
    height: "3rem"
  button-secondary:
    backgroundColor: "{colors.secondary}"
    textColor: "{colors.on-secondary}"
    typography: "{typography.label}"
    rounded: "{rounded.control}"
    padding: "0.5rem 1.25rem"
    height: "3rem"
  button-quiet:
    backgroundColor: "transparent"
    textColor: "{colors.text-secondary}"
    typography: "{typography.label}"
    rounded: "{rounded.control}"
    padding: "0.5rem 1.25rem"
    height: "3rem"
  button-danger:
    backgroundColor: "{colors.error}"
    textColor: "{colors.on-error-fill}"
    typography: "{typography.label}"
    rounded: "{rounded.control}"
    padding: "0.5rem 1.25rem"
    height: "3rem"
  button-compact:
    typography: "{typography.label}"
    rounded: "{rounded.control-compact}"
    padding: "0.3125rem 0.625rem"
    height: "2rem"
  input:
    backgroundColor: "{colors.surface-raised}"
    textColor: "{colors.text}"
    typography: "{typography.body}"
    rounded: "{rounded.control}"
    padding: "0.5rem 0.75rem"
    height: "3rem"
  badge:
    backgroundColor: "{colors.secondary}"
    textColor: "{colors.on-secondary}"
    typography: "{typography.caption}"
    rounded: "{rounded.pill}"
    padding: "0.25rem 0.625rem"
  card:
    backgroundColor: "{colors.surface-raised}"
    textColor: "{colors.text}"
    rounded: "{rounded.card}"
    padding: "1.5rem"
---

# Kumori Cirrus

The front desk ([front-desk/ui](../../front-desk/ui/README.md)) is the reference implementation for Kumori Cirrus.

## Brand & Typography

Use the [Crest cloud symbol](brand/README.md) with the DynaPuff wordmark, and reserve DynaPuff for that wordmark. Use Fredoka for display, page, and section headings (`h1`, `h2`), and Manrope for card/tile titles (`h3`), reading copy, controls, and uppercase tracked eyebrows (`0.08em`).

Header logos use transparent light/dark gradient Crest symbols; artwork overlays use a high-contrast monochrome symbol. React `Brand` accepts `appearance="auto"` (the default), `"light"`, `"dark"`, or `"overlay"`; static `.app-brand` uses the equivalent `data-appearance` attribute. Keep the wordmark typography and Cirrus UI palette unchanged. See the [brand guide](brand/README.md).

## Surfaces & Navigation

Keep the page on the neutral canvas (`--color-canvas`) and elevate focused containers—launch cards, sign-in panels, dialogs, and admin sections—onto `--color-surface-raised` with a 1px `--color-border` and `--shadow-card` / `--shadow-panel`.

Adapt navigation chrome to the workspace:

- **Artwork pages** (library hero, game detail): float a translucent overlay header over full-bleed cover art using the `--color-overlay-*` tokens and `36px` (`--control-height-topbar`) controls.
- **Standard player pages**: use a bottom-bordered canvas header with sliding active-tab indicators.
- **Administration**: use a sticky `232px` left sidebar (`196px` at `<=1100px`, stacked at `<=700px`) with sliding section indicators and an account footer card.

## Actions & Status

Use Fjord blue (`--color-primary`) for primary actions and `--color-accent-soft` for ready badges and selected navigation/controls. Pair every semantic background with its corresponding `on-*` foreground token in both themes.

Live session and workload states use explicit labels alongside the `--color-status-*` tokens and indicator dots:

- **Running**: `--color-status-running` badge + pulsing `--color-status-running-dot`.
- **Starting / pending**: `--color-status-starting` badge + `--color-status-starting-dot`.
- **Stopping / error**: `--color-status-stopping` badge + `--color-status-stopping-dot`.
- **Ready**: `--color-accent-soft` / `--color-on-accent-soft` badge (or `--color-success-soft` on neutral static surfaces).
- **Unavailable**: `--color-status-unavailable` over artwork.

## Controls, Motion & Integration

Default form and primary controls use `3rem` (`--control-height`); topbar chrome uses `2.25rem` (`--control-height-topbar`); dense filters, table actions, and viewer popups use `2rem` (`--control-height-compact`), expanding to `2.75rem` (`--control-target-touch`) on coarse pointers. Use segmented controls with a sliding raised indicator for mutually exclusive presets (such as resolution and frame rate).

Light is the default theme. Keep streamed video colors independent of the interface theme. Preserve visible keyboard focus (`--color-focus`), tactile press feedback (`scale(0.97)` on buttons), and `prefers-reduced-motion` behavior.

React apps consume `@kumori/ui` (Base UI primitives + Lucide icons) and map Cirrus tokens into Tailwind CSS via `@theme inline`. Use [tokens.css](tokens.css) for runtime values in both themes. See [the README](README.md) for static integration.
