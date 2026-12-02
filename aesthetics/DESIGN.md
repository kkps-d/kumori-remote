---
name: Kumori Cloudlight
description: Cloud-gray foundations, soft headings, and precise controls for browser streaming.
colors:
  canvas: "#eff1f1"
  surface: "#f7f8f8"
  surface-raised: "#ffffff"
  surface-muted: "#e2e6e6"
  text: "#293535"
  text-secondary: "#526161"
  text-muted: "#626e6e"
  border: "#ccd2d2"
  input-border: "#7f8d8d"
  primary: "#087f78"
  primary-hover: "#066b65"
  primary-active: "#085750"
  on-primary: "#ffffff"
  accent: "#39c5bb"
  accent-soft: "#e4f5f2"
  on-accent: "#083b38"
  on-accent-soft: "#083b38"
  secondary: "#e2e6e6"
  secondary-hover: "#ccd2d2"
  on-secondary: "#3d4a4a"
  warning: "#f2c744"
  warning-soft: "#fff7d6"
  on-warning: "#614600"
  error: "#b83255"
  error-hover: "#9e2444"
  error-active: "#801b38"
  on-error-fill: "#ffffff"
  error-soft: "#fcecf0"
  on-error: "#9e2444"
  success-soft: "#e4f5f2"
  on-success: "#085750"
  focus: "#066b65"
  selection: "#c5eae4"
  disabled: "#e2e6e6"
  on-disabled: "#526161"
typography:
  hero:
    fontFamily: '"Nunito", "Manrope", system-ui, sans-serif'
    fontSize: "clamp(2.5rem, 6vw, 4.5rem)"
    fontWeight: 800
    lineHeight: 1.05
    letterSpacing: "-0.025em"
  display:
    fontFamily: '"Nunito", "Manrope", system-ui, sans-serif'
    fontSize: "clamp(2.25rem, 3.8vw, 3rem)"
    fontWeight: 800
    lineHeight: 1.15
    letterSpacing: "-0.025em"
  headline:
    fontFamily: '"Nunito", "Manrope", system-ui, sans-serif'
    fontSize: "2rem"
    fontWeight: 800
    lineHeight: 1.15
    letterSpacing: "-0.025em"
  title:
    fontFamily: '"Nunito", "Manrope", system-ui, sans-serif'
    fontSize: "1.5rem"
    fontWeight: 800
    lineHeight: 1.15
    letterSpacing: "-0.025em"
  lead:
    fontFamily: '"Manrope", system-ui, sans-serif'
    fontSize: "1.125rem"
    fontWeight: 450
    lineHeight: 1.6
  body:
    fontFamily: '"Manrope", system-ui, sans-serif'
    fontSize: "1rem"
    fontWeight: 450
    lineHeight: 1.6
  label:
    fontFamily: '"Manrope", system-ui, sans-serif'
    fontSize: "0.875rem"
    fontWeight: 650
    lineHeight: 1.6
  caption:
    fontFamily: '"Manrope", system-ui, sans-serif'
    fontSize: "0.75rem"
    fontWeight: 450
    lineHeight: 1.6
rounded:
  sm: "0.375rem"
  control: "0.625rem"
  panel: "1rem"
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
  "12": "3rem"
  "16": "4rem"
  "20": "5rem"
components:
  button-primary:
    backgroundColor: "{colors.primary}"
    textColor: "{colors.on-primary}"
    typography: "{typography.label}"
    rounded: "{rounded.control}"
    padding: "0.5rem 1.25rem"
    height: "2.75rem"
  button-primary-hover:
    backgroundColor: "{colors.primary-hover}"
    textColor: "{colors.on-primary}"
    typography: "{typography.label}"
    rounded: "{rounded.control}"
    padding: "0.5rem 1.25rem"
    height: "2.75rem"
  button-primary-active:
    backgroundColor: "{colors.primary-active}"
    textColor: "{colors.on-primary}"
    typography: "{typography.label}"
    rounded: "{rounded.control}"
    padding: "0.5rem 1.25rem"
    height: "2.75rem"
  button-secondary:
    backgroundColor: "{colors.secondary}"
    textColor: "{colors.on-secondary}"
    typography: "{typography.label}"
    rounded: "{rounded.control}"
    padding: "0.5rem 1.25rem"
    height: "2.75rem"
  button-secondary-hover:
    backgroundColor: "{colors.secondary-hover}"
    textColor: "{colors.on-secondary}"
    typography: "{typography.label}"
    rounded: "{rounded.control}"
    padding: "0.5rem 1.25rem"
    height: "2.75rem"
  button-quiet:
    backgroundColor: "transparent"
    textColor: "{colors.text-secondary}"
    typography: "{typography.label}"
    rounded: "{rounded.control}"
    padding: "0.5rem 1.25rem"
    height: "2.75rem"
  button-danger:
    backgroundColor: "{colors.error}"
    textColor: "{colors.on-error-fill}"
    typography: "{typography.label}"
    rounded: "{rounded.control}"
    padding: "0.5rem 1.25rem"
    height: "2.75rem"
  button-danger-hover:
    backgroundColor: "{colors.error-hover}"
    textColor: "{colors.on-error-fill}"
    typography: "{typography.label}"
    rounded: "{rounded.control}"
    padding: "0.5rem 1.25rem"
    height: "2.75rem"
  button-danger-active:
    backgroundColor: "{colors.error-active}"
    textColor: "{colors.on-error-fill}"
    typography: "{typography.label}"
    rounded: "{rounded.control}"
    padding: "0.5rem 1.25rem"
    height: "2.75rem"
  button-disabled:
    backgroundColor: "{colors.disabled}"
    textColor: "{colors.on-disabled}"
    typography: "{typography.label}"
    rounded: "{rounded.control}"
    padding: "0.5rem 1.25rem"
    height: "2.75rem"
  input:
    backgroundColor: "{colors.surface-raised}"
    textColor: "{colors.text}"
    typography: "{typography.body}"
    rounded: "{rounded.control}"
    padding: "0.5rem 0.75rem"
    height: "2.75rem"
  navigation:
    backgroundColor: "transparent"
    textColor: "{colors.text-secondary}"
    typography: "{typography.label}"
    rounded: "{rounded.control}"
    padding: "0.5rem 0.75rem"
    height: "2.75rem"
  tab:
    backgroundColor: "transparent"
    textColor: "{colors.text-secondary}"
    typography: "{typography.label}"
    rounded: "{rounded.control}"
    padding: "0.5rem 1rem"
    height: "2.75rem"
  badge:
    backgroundColor: "{colors.secondary}"
    textColor: "{colors.on-secondary}"
    typography: "{typography.caption}"
    rounded: "{rounded.pill}"
    padding: "0.25rem 0.5rem"
  panel:
    backgroundColor: "{colors.surface}"
    textColor: "{colors.text}"
    rounded: "{rounded.panel}"
    padding: "1.5rem"
  notice:
    backgroundColor: "{colors.accent-soft}"
    textColor: "{colors.on-accent-soft}"
    typography: "{typography.label}"
    rounded: "{rounded.control}"
    padding: "1rem"
---

# Design System: Kumori Cloudlight

## Overview

**Creative North Star: "Cloudlight"**

Cloudlight makes a technical streaming product approachable through cloud-gray structure, soft headings, and precise controls. It is shared by the streaming client, front desk, and future landing page; each surface chooses its own composition and density.

Light neutral surfaces carry the work. Teal points toward action, while yellow and raspberry explain meaningful states. Rounded typography provides personality without turning every container into a bubble. The cloud symbol is provisional; no final logo, character artwork, or raster assets are established.

This frontmatter records the default light variant. [DESIGN-dark.md](DESIGN-dark.md) records the companion dark palette. Set `data-theme="dark"` on the document root; typography, spacing, geometry, and component semantics stay shared.

**Key Characteristics:**

- Light cloud-gray canvas and quiet gray secondary controls.
- Nunito headings paired with readable Manrope body text and labels.
- Teal actions, yellow warnings, and raspberry errors supported by words and icons.
- Visible keyboard focus and reduced-motion support.

Runtime source of truth: [tokens.css](tokens.css), with reusable behavior in [components.css](components.css). Frontmatter records resolved token values; update it and the sidecar when runtime tokens change. `colors.<name>` maps to `--color-<name>`, `rounded.<name>` to `--radius-<name>`, and `spacing.<step>` to `--space-<step>`. Primitive colors are resolved rather than chained through frontmatter references. Component heights describe the default minimum, not a fixed height.

## Colors

Cloud gray provides structure; character-inspired hues provide useful signals rather than official character palettes.

### Primary

- **Miku-inspired teal:** `primary`, `primary-hover`, and `primary-active` are the deeper action colors; `on-primary` supplies their light label. `accent` is the brighter personality color, with `accent-soft` and `on-accent` for gentle emphasis.
- Pair bright `accent` with `on-accent` and tinted `accent-soft` with `on-accent-soft`. The split keeps soft notices and selected tabs readable in both themes.
- **Positive teal:** `success-soft` and `on-success` share the teal family. A check and a label distinguish success from an action.

### Secondary

- **Cloud gray:** `secondary`, `secondary-hover`, and `on-secondary` support quieter controls without competing with the main action.

### Tertiary

- **Neru-inspired yellow:** `warning`, `warning-soft`, and `on-warning` flag a condition needing attention.
- **Teto-inspired raspberry:** `error`, `error-hover`, and `error-active` identify destructive actions; `error-soft` and `on-error` explain failures.
- Filled destructive actions use `on-error-fill`, independently of the foreground for soft error notices.

### Neutral

- `canvas`, `surface`, `surface-raised`, and `surface-muted` establish the light tonal hierarchy.
- `text`, `text-secondary`, and `text-muted` separate reading, supporting information, and placeholders. `border` divides regions; `input-border` gives fields a stronger edge.
- `disabled` and `on-disabled` retain readable unavailable controls. `focus` identifies keyboard location; `selection` supports selected text.

**The Color Has a Job Rule.** Let neutrals own the surface. Use teal for action and positive states; reserve yellow and raspberry for warnings and errors, with an icon and label carrying the meaning.

## Typography

**Display Font:** Nunito, with Manrope, system-ui, and sans-serif fallbacks.

**Body Font:** Manrope, with system-ui and sans-serif fallbacks.

**Code Font:** ui-monospace, Cascadia Code, SFMono-Regular, monospace; limited to technical values.

The pairing is friendly in headings and composed in operation. Both primary families are self-hosted variable fonts. Use sentence case for interface language.

| Role     | Runtime size token | Use                                                             |
| -------- | ------------------ | --------------------------------------------------------------- |
| Hero     | `--text-hero`      | Spacious landing display; the study uses a tighter line height. |
| Display  | `--text-display`   | Page titles.                                                    |
| Headline | `--text-heading`   | Major app sections.                                             |
| Title    | `--text-title`     | Component and smaller section headings.                         |
| Lead     | `--text-lead`      | Emphasized introductory body text.                              |
| Body     | `--text-body`      | Reading and field values.                                       |
| Label    | `--text-label`     | Controls, navigation, helper text.                              |
| Caption  | `--text-caption`   | Metadata and compact status.                                    |

Heading roles use `--font-heading`, `--weight-heading`, and `--tracking-heading`; body roles use `--font-body` and `--weight-body`. Labels use `--weight-label`. Heading line height comes from `--leading-heading`; ordinary text uses `--leading-body`. Buttons override label line height to (1.4); badges use (1.5) and the label weight. Technical values use (0.8rem / 1.5). The body reading measure is `--reading-width` (68ch).

**The Soft Voice, Clear Controls Rule.** Keep rounded Nunito in headings and Manrope in body text, labels, navigation, and data. The provisional wordmark is not a heading-weight exception for product screens.

## Layout

Use the implemented quarter-rem spacing scale, from compact icon gaps to broad section separation. Default controls have a minimum height of `--control-height` (2.75rem); panels use `space-6` padding. `--content-max` (75rem) is an available content-width token, and text uses the separate reading measure.

Allow controls and navigation to wrap, shrink grid children and fields within their containers, and stack related content as space narrows. Long user text wraps rather than forcing horizontal overflow. The reference preview demonstrates changes at (1100px), (760px), and (360px), plus a wide-screen adjustment at (1600px). These are preview breakpoints, not universal application requirements. Its fixed rail, specimen columns, and landing study belong to [preview.css](preview.css), not the shared component contract.

## Elevation & Depth

Ordinary components are flat. Near-white surfaces over cloud gray, restrained borders, and clear text hierarchy provide depth. `--shadow-floating` (0 8px 28px rgb(31 41 41 / 12%)) is available for floating layers but is not applied to current primitives.

**The Tonal Ground Rule.** Separate ordinary surfaces with neutral tone and a quiet border. Reserve the floating shadow token for a genuinely floating layer; the current primitives stay flat.

State transitions use `--duration-fast` for button backgrounds. The normal and entry duration tokens are available; the preview's connection reveal uses the entry duration and `--ease-out`. Reduced motion zeroes duration tokens and removes the preview reveal animation. Do not infer a general entrance-animation requirement from that example.

## Shapes

Corners are modest on controls (`control`), broader on panels (`panel`), and fully rounded only on compact badges (`pill`); the small radius supports details such as the neutral ramp. Fields and panels have a one-pixel border. Inline icons use SVG strokes (1.75), rounded caps and joins, and a typical size of (1.125rem); badge icons shrink to (0.875rem).

## Components

### Buttons

Clear actions with a softer edge. Primary, secondary, quiet, and danger variants share the control radius, minimum control height, label weight, and compact padding. Primary and danger deepen through hover and press; secondary and quiet use neutral hover/press fills. Disabled controls use explicit disabled colors and a not-allowed cursor; busy controls use a progress cursor. The global focus treatment is a (3px) teal outline with a (3px) offset. Set appropriate native or ARIA state and implement unavailable behavior; CSS alone does not disable an anchor.

### Inputs / Fields

Persistent labels sit above white fields; helper or error text sits below. Inputs and selects share control geometry. Placeholder text uses muted gray, invalid inputs use a raspberry border plus an error message, and disabled fields use neutral disabled tokens. Keep the global focus outline; there is no separate hover color in the source. Native checkboxes use the primary teal accent and a label-sized click row.

### Navigation

Tabs wrap and distinguish selection with a pale teal fill and dark teal text. The preview navigation demonstrates a neutral hover fill and near-white current location, with the same label typography and control radius. Current, selected, and keyboard focus states must remain distinguishable. Rail placement is preview-specific. The sidecar tab snippet records appearance; application code supplies keyboard tab behavior and panel switching.

### Chips

Status badges are compact pills, not action buttons. Neutral, success, warning, and error variants pair a soft fill with a darker foreground. Status icons and words preserve meaning without color. Badges have no invented hover state.

### Cards / Containers

Panels use a quiet surface, panel radius, one-pixel neutral border, and `space-6` padding. They have no default shadow or interactive hover treatment. Compose task-specific content inside them rather than inheriting the preview's specimen layout.

### Notices

Informational, warning, and error notices align an inline SVG with explanatory text on a soft semantic fill. Use the control radius and `space-4` padding. Name the issue and the recovery; choose live-region behavior only when the message changes dynamically. Static notices do not acquire button states.

## Do's and Don'ts

### Do:

- Do start with cloud-gray canvas, near-white work areas, and deep-gray text.
- Do give each task a clear primary action and support it with gray secondary controls.
- Do pair status color with explanatory text and an appropriate inline SVG icon.
- Do preserve visible focus, readable contrast, and reduced-motion preferences.
- Do share the tokens across surfaces while adapting layout to each task.

### Don't:

- Don't use the bright accent as a substitute for the deeper primary-action or text colors.
- Don't turn yellow and raspberry into unrelated decorative accents.
- Don't put bubbles around every block or replace precise controls with oversized rounded shapes.
- Don't promote the preview rail, specimen grids, or illustrative session data into global layout rules.
- Don't treat the provisional cloud mark as approved brand artwork or imply official character colors.
