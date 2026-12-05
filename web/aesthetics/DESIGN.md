---
name: Kumori Cirrus
description: Neutral gray planes, Fjord blue actions, and a continuous Kumori header.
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

Cirrus makes Kumori approachable through neutral gray planes, generous rounded headings, and precise controls. A continuous top bar shares the page ground, while blue identity, actions, and bold resource selection create a clear hierarchy. It serves the front desk, streaming client, and future landing page with one coherent visual language.

Fredoka gives major headings a soft presence; Manrope keeps operation readable. DynaPuff adds character only to the Kumori wordmark. Fjord blue directs action and selection; readiness remains neutral, while yellow and red explain warnings and errors.

This frontmatter records the default light theme. [DESIGN-dark.md](DESIGN-dark.md) records resolved dark colors. Runtime truth is [tokens.css](tokens.css) and [components.css](components.css); the sidecar extends this guide with stateful component snippets. Color, radius, and spacing keys map to their corresponding CSS custom properties. Component heights describe minimums, not fixed heights.

**Key Characteristics:**

- Neutral gray open planes, a continuous header, and generous heading space.
- Fredoka headings, Manrope operation, and a DynaPuff-only wordmark.
- Blue actions and bold resource selection, paired dark colors, and visible keyboard focus.

## Colors

Equal-channel gray supplies the page ground and supporting surfaces. Fjord blue carries identity, action, and selected-resource emphasis in both themes.

### Primary

Fjord blue fills connection and save actions, with dedicated hover, active, and on-primary roles. Navy fills selected resources and reusable selected tabs through the accent-soft/on-accent-soft pair; the token name does not imply a pale tint. Selected resources also use selected-border. Brand, heading, and icon have explicit semantic roles. Text selection has its own foreground/background pair.

### Secondary

Neutral secondary fills support quieter actions without competing with the primary task. Readiness uses neutral success-soft/on-success with a check icon and explicit label.

### Tertiary

Yellow warns about unavailable or unstable connections. Red identifies validation failures, recovery notices, and destructive actions. Filled destructive actions use on-error-fill; soft errors use on-error.

### Neutral

Canvas and working surface share the same neutral gray; raised fields and muted supporting regions provide local contrast. The header has no bottom divider, and the selected reference has no enclosing workspace frame. Text roles separate reading, supporting information, and placeholders. Border, input-border, focus, and disabled pairs retain distinct jobs.

**The Semantic Accent Rule.** Use Fjord blue for identity, action, and selection; keep readiness neutral, yellow for warnings, and red for errors. Preserve words and icons alongside color.

## Typography

The frontmatter distinguishes logo, landing display, workspace headline, body, button label, and badge caption roles. All three families are local variable fonts. The wordmark inherits body leading and uses the logo family and weight tokens.

Global headings use Fredoka (500), 1.15 leading, and -0.025em tracking. Workspace and landing titles use the more specific frontmatter roles. Selected-resource titles use `clamp(2rem, 3.5vw, 3rem)`; ordinary section headings use 2rem or 1.5rem. Operational collection headings override the display face with Manrope (700) at 1.125rem/1.35. Resource-list names use 0.875rem/700, metadata 0.75rem, and facts 0.875rem/650. Body measure is 66ch; the landing introduction is 38ch. Technical values use the monospace stack at 0.8rem/1.5.

**The Wordmark Only Rule.** Use DynaPuff only for the Kumori wordmark. Keep Fredoka for major headings and Manrope for operation.

## Layout

Load standalone `tokens.css` before standalone `components.css`; keep the local `fonts/` directory. Set `data-theme="dark"` on the document root before paint when restoring dark mode. Components include global body, heading, selection, and focus rules. `preview.css`, `preview-theme.js`, and `preview.js` implement reference chrome and simulated interactions, not production application behavior.

The front desk balances an open selected-resource plane and library in a 1.15:0.85 grid with a 2.5rem gap. Interior padding is 2.5rem. At 1000px the gap becomes 1.5rem; at 760px product splits stack, padding becomes 1.25rem, and the desk gap becomes 2rem. At 440px padding is 16px, selected actions take full width, and workspace button horizontal padding is 12px. Notices then use 12px padding and an 8px gap. The landing supporting plane uses 16px padding and a 1.5rem title at that width.

Standard controls use a 3rem minimum height. Dense operational surfaces can opt into shared compact variants: 2rem controls and menu choices, with a 2.75rem minimum target when a coarse pointer is present. Resource choices wrap and retain a 5rem minimum height. Streaming and landing compositions share the same primitives; media pixels remain independent of interface theme. At 440px source-to-browser routes stack vertically with a rotated 3rem connector. The reference uses a centered 1440px shell with 24px horizontal padding, reduced to 8px at 440px. Its borderless header shares the canvas, wraps navigation onto a new row at 1000px, and keeps the wordmark on one line. It hides the renderer's duplicate app bar and removes the workspace shell border, corner clipping, and fill so the page reads as one continuous plane. The reusable app bar remains available without a bottom divider.

## Elevation & Depth

Ordinary components are flat. Neutral planes, restrained borders, and clear text hierarchy provide depth. The floating-shadow token remains available (`0 8px 28px rgb(31 41 41 / 12%)` in light); no current primitive applies it.

**The Open Planes Rule.** Keep the header continuous with the page ground, and separate the selected-resource details from the library through space. Reserve the bold navy field for selected resource rows rather than enclosing every block in a card.

Background state transitions use 120ms and `cubic-bezier(0.16, 1, 0.3, 1)`. Normal and entrance durations remain available at 200ms and 280ms. Shared React popups use a trigger-anchored fade and 98–100% scale, with 120ms exits; touch popups retain full scale. Dialogs fade with 6px of settling travel. Disclosures expand in 200ms, selected tab fills glide between controls, and choice indicators, theme icons, and newly inserted notices use brief state transitions. Regular buttons retain background hover feedback. The streaming Connect action alone moves its arrow on hover and sends it out on valid activation over 180ms. Light/dark changes use a 200ms native view-transition crossfade with fixed geometry. Reduced motion and unsupported browsers switch immediately; repeated toggles replace the previous transition. Reduced motion zeroes those duration tokens. Only the connecting route has authored continuous movement: a 700ms linear dashed path that becomes static under reduced motion.

## Shapes

Standard controls have measured 12px corners; compact controls use 8px corners. Standard panels retain 16px corners; compact papers use 12px corners. Compact dropdown item corners subtract the 4px inset and 1px border from the paper radius, keeping hover highlights concentric. Status badges retain pill corners. Resource choices share the control corner. Fields and panels use 1px borders. Focus is a 3px outline with a 3px offset. Inline SVG icons use rounded caps and joins with a typical 1.125rem size and 1.75 stroke width; badge icons are 0.875rem. The approved Fold symbol is a one-color geometric cloud with a curved negative-space fold; no character artwork is established.

## Components

### Wordmark

The Kumori wordmark alone uses the logo family and weight. Product branding pairs it with the approved 1.75rem Fold cloud symbol in the brand color. `brand/fold.svg` is the canonical geometry; its negative space stays transparent. Use its filled silhouette without an outline. The shared React brand and reference use this SVG as a CSS mask so it inherits the theme’s brand ink. `brand/favicon.svg` uses the same geometry with light/dark browser inks. The reference shares this geometry and uses the matching heading role. Wordmarks are 1.5rem with -0.03em tracking.

### Buttons

Primary, secondary, quiet, and danger actions share control geometry and label type. Primary and danger have dedicated hover and active roles; secondary uses secondary-hover for both. Quiet actions gain secondary fill. Disabled actions use the disabled pair and a not-allowed cursor; busy actions use a progress cursor. The global focus outline remains visible.

Compact buttons use the same semantic variants, 13px labels, 16px icons, and reduced padding. The streaming viewer opts into compact buttons, badges, menus, selects, popovers, and dialogs. Menu group labels use heavier uppercase heading ink with slight tracking, distinct from mixed-case options.

### Inputs / Fields

Persistent labels sit above raised fields; helper or error text sits below. Inputs and selects use input-border, control corners, and 0.5rem 0.75rem padding. Invalid input gets an error border plus explanatory text. Disabled fields use the disabled pair. Native checkboxes use primary blue and a label-sized click row.

### Navigation

Reusable filled tabs wrap with a 0.25rem gap; hover uses secondary and selection uses the navy accent pair. The reference header instead uses ordinary quiet buttons: selected context gets heading color and weight 800, while the theme control uses the ordinary secondary button. These header controls retain shared hover, active, disabled, and focus rules. Preserve tab semantics, focus, and keyboard switching in the consuming application.

### Floating controls

Shared React menus, select popups, and popovers use raised surfaces with a visible input-border edge so they remain distinct from similarly colored panels. Placement defaults to bottom/start with an 8px offset and viewport inset; start/end alignment and side placement flip when space requires it. Consumers can supply placement, offset, anchor, and collision arguments.

### Chips

Status badges are noninteractive pills using caption type and 0.25rem 0.5rem padding. Neutral, success, warning, and error pairs accompany explicit status text and inline SVG icons. Badges normally stay on one line; the landing supporting plane permits its descriptive badge to wrap within the available width.

### Cards / Containers

Panels use surface fill, a 1px border, panel corners, and 1.5rem padding without a default shadow. Reusable workspace shells clip overflow at panel corners; the selected reference removes that enclosing frame. Resource choices have transparent resting fill, secondary hover, and a visible selected-border with a bold navy accent pair; selected metadata inherits the selected foreground.

### Notices

Notices align inline SVG with explanation and recovery text on a soft semantic fill. They use control corners and 1rem padding before the narrow-screen adjustment. Live-region behavior belongs to dynamic updates; static notices are not actions.

## Do's and Don'ts

- Do preserve paired semantic foregrounds and backgrounds in both themes.
- Do keep controls at their default 3rem minimum height and retain visible focus.
- Do keep explicit resource status, unavailable explanations, and recovery guidance.
- Do keep the header continuous with the neutral page and reserve the navy field for selected resources.
- Don't use DynaPuff for headings, labels, data, or controls.
- Don't use warning and error hues as unrelated action accents.
- Don't promote reference chrome or simulated connections into product behavior.
