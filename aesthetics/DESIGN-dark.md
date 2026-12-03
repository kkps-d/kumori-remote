---
name: Kumori Cirrus Dark
description: Graphite cloud planes with paired semantic accents.
colors:
  canvas: "#1d2524"
  surface: "#26312e"
  surface-raised: "#2d3335"
  surface-muted: "#303e39"
  text: "#e7ebeb"
  text-secondary: "#b4bebe"
  text-muted: "#a3afaf"
  border: "#465052"
  input-border: "#7f8d8d"
  primary: "#74d6ca"
  primary-hover: "#c5eae4"
  primary-active: "#39c5bb"
  on-primary: "#083b38"
  accent: "#39c5bb"
  accent-soft: "#203b37"
  on-accent: "#083b38"
  on-accent-soft: "#c5eae4"
  secondary: "#343d3f"
  secondary-hover: "#445052"
  on-secondary: "#e2e6e6"
  warning: "#f2c744"
  warning-soft: "#3a3220"
  on-warning: "#ffecaa"
  error: "#e98ba4"
  error-hover: "#f7d2dd"
  error-active: "#e56b87"
  on-error-fill: "#1f2929"
  error-soft: "#3c2730"
  on-error: "#f7d2dd"
  success-soft: "#203b37"
  on-success: "#c5eae4"
  focus: "#74d6ca"
  selection: "#c5eae4"
  disabled: "#2d3335"
  on-disabled: "#a3afaf"
---

# Design System: Kumori Cirrus Dark

## Overview

Graphite cloud planes support dim rooms while retaining Cirrus's open composition. This companion to [DESIGN.md](DESIGN.md) records every resolved semantic color, including unchanged inherited roles. Light remains the default; use `data-theme="dark"` on the document root.

## Colors

The source is the dark selector in [tokens.css](tokens.css). Canvas, working surface, and muted supporting regions retain separate tones. Primary fills become pale teal with dark labels. Secondary controls use graphite with light text. Yellow warnings and raspberry errors keep their semantic meanings.

**The Paired Foregrounds Rule.** Use on-accent on bright accent, on-accent-soft on tinted accent, on-error-fill on filled destructive actions, and on-error on soft error notices.

## Typography

Inherit Fredoka headings, Manrope operation, and the DynaPuff-only Kumori wordmark from the main guide. Font weights, sizes, and reading measures remain shared. Use semantic text roles rather than reduced opacity.

## Layout

Preserve the same open planes, wrapping behavior, responsive stacking, and 3rem control minimum. Interface theme does not recolor streamed media.

## Elevation & Depth

Keep ordinary components flat and separate regions with neutral tone and borders. The available floating shadow becomes `0 8px 28px rgb(0 0 0 / 32%)`; it is not applied to current primitives. Motion and reduced-motion behavior remain shared.

## Shapes

Inherit 12px control corners, 16px panel corners, badge pills, and the same inline SVG geometry.

## Components

Existing controls adapt through semantic tokens. Fields use raised graphite fill; focus becomes pale teal. Disabled controls retain readable text. Hover, pressed, validation, recovery, and selected-resource states preserve their behavior. The reference toggle demonstrates theme switching; applications own saved preference policy.

## Do's and Don'ts

- Do preserve semantic foreground/background pairs.
- Do retain explicit status and recovery text with icons.
- Don't invert the page or alter media colors.
- Don't extend the logo face to headings or controls.
