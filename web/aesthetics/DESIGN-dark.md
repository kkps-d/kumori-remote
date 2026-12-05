---
name: Kumori Cirrus Dark
description: Neutral graphite planes, pale Fjord blue actions, and bold navy selection.
colors:
  canvas: "#242424"
  surface: "#242424"
  surface-raised: "#303030"
  surface-muted: "#303030"
  text: "#e8ecef"
  text-secondary: "#bbc3c8"
  text-muted: "#bbc3c8"
  border: "#565656"
  input-border: "#969696"
  primary: "#a3ceda"
  primary-hover: "#c3e2ea"
  primary-active: "#8bbaca"
  on-primary: "#163540"
  accent: "#a3ceda"
  accent-soft: "#315566"
  on-accent: "#e0f0f7"
  on-accent-soft: "#e8f2f7"
  secondary: "#3b3b3b"
  secondary-hover: "#4b4b4b"
  on-secondary: "#e6edf2"
  warning: "#eed286"
  warning-soft: "#403721"
  on-warning: "#f5df9e"
  error: "#f4aba7"
  error-hover: "#ffd1cc"
  error-active: "#e89694"
  on-error-fill: "#391f24"
  error-soft: "#422b31"
  on-error: "#ffd0cc"
  success-soft: "#3b3b3b"
  on-success: "#e6edf2"
  focus: "#a3ceda"
  selection: "#345d70"
  disabled: "#3b3b3b"
  on-disabled: "#bbc3c8"
  brand: "#c8dce7"
  heading: "#c8dce7"
  icon: "#a3ceda"
  selected-border: "#9ab7c4"
  reference: "#242424"
---

# Design System: Kumori Cirrus Dark

## Overview

Neutral graphite planes support dim rooms while retaining Cirrus's continuous header and open composition. This companion to [DESIGN.md](DESIGN.md) records every resolved semantic color, including unchanged inherited roles. Light remains the default; use `data-theme="dark"` on the document root.

## Colors

The source is the dark selector in [tokens.css](tokens.css). Canvas and working surface share one equal-channel graphite ground; raised fields and muted supporting regions share a lighter neutral plane. Primary fills become pale Fjord blue with dark blue labels, while selected resources retain a bold navy field and visible selected-border. Brand and heading become pale blue-gray, and icons use the blue icon role. Secondary controls and readiness remain neutral with light text. Yellow warnings and red errors keep their semantic meanings.

**The Paired Foregrounds Rule.** Use on-primary on primary actions, on-accent-soft on navy selected fields, on-error-fill on filled destructive actions, and on-error on soft error notices.

## Typography

Inherit Fredoka headings, Manrope operation, and the DynaPuff-only Kumori wordmark from the main guide. Font weights, sizes, and reading measures remain shared. Use semantic text roles rather than reduced opacity.

## Layout

Preserve the same open planes, wrapping behavior, responsive stacking, and default 3rem control minimum. Opt-in compact controls use the same shared 2rem size and 2.75rem coarse-pointer targets as the light theme. Interface theme does not recolor streamed media.

## Elevation & Depth

Keep ordinary components flat and separate regions with neutral tone and borders. The available floating shadow becomes `0 8px 28px rgb(0 0 0 / 32%)`; it is not applied to current primitives. Motion and reduced-motion behavior remain shared.

## Shapes

Inherit 12px standard control corners, 8px compact control corners, 16px standard and 12px compact panel corners, concentric compact dropdown highlights, badge pills, and the same inline SVG geometry.

## Components

Existing controls adapt through semantic tokens. Fields use raised neutral graphite fill; focus becomes pale Fjord blue. Header navigation remains quiet with heading-colored selected text and a secondary theme control; the top bar has no divider or enclosing workspace frame. Disabled controls retain readable text. Hover, pressed, validation, recovery, and selected-resource states preserve their behavior. The reference toggle demonstrates theme switching; applications own saved preference policy.

## Do's and Don'ts

- Do preserve semantic foreground/background pairs.
- Do retain explicit status and recovery text with icons.
- Don't invert the page or alter media colors.
- Don't extend the logo face to headings or controls.
