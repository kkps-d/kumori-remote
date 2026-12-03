---
name: Kumori Cirrus
description: Open cloud-gray planes, clear controls, and a distinctive Kumori wordmark.
colors:
  canvas: "#edf0ef"
  surface: "#fafbfa"
  surface-raised: "#ffffff"
  surface-muted: "#e0e6e3"
  text: "#293535"
  text-secondary: "#526161"
  text-muted: "#526161"
  border: "#ccd2d2"
  input-border: "#7f8d8d"
  primary: "#076e68"
  primary-hover: "#085750"
  primary-active: "#083b38"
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
  logo:
    fontFamily: '"DynaPuff", "Manrope", system-ui, sans-serif'
    fontSize: "1.5rem"
    fontWeight: 500
    lineHeight: 1.4
    letterSpacing: "-0.03em"
  display:
    fontFamily: '"Fredoka", "Manrope", system-ui, sans-serif'
    fontSize: "clamp(2.5rem, 5.5vw, 4.5rem)"
    fontWeight: 500
    lineHeight: 1.05
    letterSpacing: "-0.025em"
  headline:
    fontFamily: '"Fredoka", "Manrope", system-ui, sans-serif'
    fontSize: "clamp(2.25rem, 4.2vw, 3.75rem)"
    fontWeight: 500
    lineHeight: 1.08
    letterSpacing: "-0.025em"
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
  caption:
    fontFamily: '"Manrope", system-ui, sans-serif'
    fontSize: "0.75rem"
    fontWeight: 650
    lineHeight: 1.5
rounded:
  sm: "0.375rem"
  control: "0.75rem"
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
    padding: "0.25rem 0.5rem"
  panel:
    backgroundColor: "{colors.surface}"
    textColor: "{colors.text}"
    rounded: "{rounded.panel}"
    padding: "1.5rem"
---

# Design System: Kumori Cirrus

## Overview

**Creative North Star: "Open planes"**

Cirrus makes Kumori approachable through open cloud-gray planes, generous rounded headings, and precise controls. It serves the front desk, streaming client, and future landing page with one coherent visual language.

Fredoka gives major headings a soft presence; Manrope keeps operation readable. DynaPuff adds character only to the Kumori wordmark. Teal directs action, while yellow and raspberry explain meaningful states.

This frontmatter records the default light theme. [DESIGN-dark.md](DESIGN-dark.md) records resolved dark colors. Runtime truth is [tokens.css](tokens.css) and [components.css](components.css); the sidecar extends this guide with stateful component snippets. Color, radius, and spacing keys map to their corresponding CSS custom properties. Component heights describe minimums, not fixed heights.

**Key Characteristics:**

- Open planes and generous heading space.
- Fredoka headings, Manrope operation, and a DynaPuff-only wordmark.
- Semantic accents, paired dark colors, and visible keyboard focus.

## Colors

Cloud gray supplies structure. Character-inspired accent families describe useful signals, not official character palettes.

### Primary

Primary teal fills connection and save actions, with deeper hover and active roles. Soft teal identifies selected controls and positive states; a label and icon distinguish their meanings. Bright accent and text selection have dedicated foregrounds.

### Secondary

Neutral secondary fills support quieter actions without competing with the primary task.

### Tertiary

Yellow warns about unavailable or unstable connections. Raspberry identifies validation failures, recovery notices, and destructive actions. Filled destructive actions use on-error-fill; soft errors use on-error.

### Neutral

Canvas, surface, raised surface, and muted surface separate the ground, working plane, fields, and supporting regions. Text roles separate reading, supporting information, and placeholders. Border, input-border, focus, and disabled pairs retain distinct jobs.

**The Semantic Accent Rule.** Use teal for action and positive states, yellow for warnings, and raspberry for errors; preserve words and icons alongside color.

## Typography

The frontmatter distinguishes logo, landing display, workspace headline, body, button label, and badge caption roles. All three families are local variable fonts. The logo role records the reference wordmark's 1.4 leading; the product wordmark inherits body leading. Both wordmarks use the logo family and weight tokens.

Global headings use Fredoka (500), 1.15 leading, and -0.025em tracking. Workspace and landing titles use the more specific frontmatter roles. Selected-resource titles use `clamp(2rem, 3.5vw, 3rem)`; ordinary section headings use 2rem or 1.5rem. Operational collection headings override the display face with Manrope (700) at 1.125rem/1.35. Resource-list names use 0.875rem/700, metadata 0.75rem, and facts 0.875rem/650. Body measure is 66ch; the landing introduction is 38ch. Technical values use the monospace stack at 0.8rem/1.5.

**The Wordmark Only Rule.** Use DynaPuff only for the Kumori wordmark. Keep Fredoka for major headings and Manrope for operation.

## Layout

Load standalone `tokens.css` before standalone `components.css`; keep the local `fonts/` directory. Set `data-theme="dark"` on the document root before paint when restoring dark mode. Components include global body, heading, selection, and focus rules. `preview.css`, `preview-theme.js`, and `preview.js` implement reference chrome and simulated interactions, not production application behavior.

The front desk balances an open selected-resource plane and library in a 1.15:0.85 grid with a 2.5rem gap. Interior padding is 2.5rem. At 1000px the gap becomes 1.5rem; at 760px product splits stack, padding becomes 1.25rem, and the desk gap becomes 2rem. At 440px padding is 16px, selected actions take full width, and workspace button horizontal padding is 12px. Notices then use 12px padding and an 8px gap. The landing supporting plane uses 16px padding and a 1.5rem title at that width.

Controls use a 3rem minimum height. Resource choices wrap and retain a 5rem minimum height. Streaming and landing compositions share the same primitives; media pixels remain independent of interface theme. At 440px source-to-browser routes stack vertically with a rotated 3rem connector. The reference page's header and specimen arrangement are not application layout requirements.

## Elevation & Depth

Ordinary components are flat. Neutral planes, restrained borders, and clear text hierarchy provide depth. The floating-shadow token remains available (`0 8px 28px rgb(31 41 41 / 12%)` in light); no current primitive applies it.

**The Open Planes Rule.** Separate the selected resource from the library through space and neutral tone rather than enclosing every block in a card.

Background state transitions use 120ms and `cubic-bezier(0.16, 1, 0.3, 1)`. Normal and entrance durations remain available at 200ms and 280ms. Reduced motion zeroes those duration tokens. Only the connecting route has authored continuous movement: a 700ms linear dashed path that becomes static under reduced motion.

## Shapes

Controls have measured 12px corners, panels 16px corners, and compact status badges pill corners. Resource choices share the control corner. Fields and panels use 1px borders. Focus is a 3px outline with a 3px offset. Inline SVG icons use rounded caps and joins with a typical 1.125rem size and 1.75 stroke width; badge icons are 0.875rem. The cloud reference symbol is geometric; no character artwork is established.

## Components

### Wordmark

The Kumori wordmark alone uses the logo family and weight. Product branding pairs it with a 1.75rem teal cloud icon; reference chrome uses a 2rem icon. Both wordmarks are 1.5rem with -0.03em tracking.

### Buttons

Primary, secondary, quiet, and danger actions share control geometry and label type. Primary and danger have dedicated hover and active roles; secondary uses secondary-hover for both. Quiet actions gain secondary fill. Disabled actions use the disabled pair and a not-allowed cursor; busy actions use a progress cursor. The global focus outline remains visible.

### Inputs / Fields

Persistent labels sit above raised fields; helper or error text sits below. Inputs and selects use input-border, control corners, and 0.5rem 0.75rem padding. Invalid input gets an error border plus explanatory text. Disabled fields use the disabled pair. Native checkboxes use primary teal and a label-sized click row.

### Navigation

Tabs wrap with a 0.25rem gap. Hover uses secondary; selection uses the soft accent pair. Retain tab semantics, focus, and keyboard switching in the consuming application.

### Chips

Status badges are noninteractive pills using caption type and 0.25rem 0.5rem padding. Neutral, success, warning, and error pairs accompany explicit status text and inline SVG icons. Badges normally stay on one line; the landing supporting plane permits its descriptive badge to wrap within the available width.

### Cards / Containers

Panels use surface fill, a 1px border, panel corners, and 1.5rem padding without a default shadow. Workspace shells clip overflow at panel corners. Resource choices have transparent resting fill, secondary hover, and a selected input-border plus soft-accent pair; selected metadata inherits the selected foreground.

### Notices

Notices align inline SVG with explanation and recovery text on a soft semantic fill. They use control corners and 1rem padding before the narrow-screen adjustment. Live-region behavior belongs to dynamic updates; static notices are not actions.

## Do's and Don'ts

- Do preserve paired semantic foregrounds and backgrounds in both themes.
- Do keep controls at their default 3rem minimum height and retain visible focus.
- Do keep explicit resource status, unavailable explanations, and recovery guidance.
- Don't use DynaPuff for headings, labels, data, or controls.
- Don't use warning and error hues as unrelated action accents.
- Don't promote reference chrome or simulated connections into product behavior.
