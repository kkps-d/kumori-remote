---
name: Kumori Cloudlight — Dark
description: Graphite cloud surfaces with soft gray text and clear semantic accents.
colors:
  canvas: "#1c2022"
  surface: "#252a2c"
  surface-raised: "#2d3335"
  surface-muted: "#222729"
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

# Cloudlight dark variant

## Overview

Graphite cloud layers suit dim rooms and longer streaming sessions. This is a theme of [Cloudlight](DESIGN.md), sharing its type, layout, shapes, and components. Light remains the default. The runtime source is the `:root[data-theme="dark"]` block in [tokens.css](tokens.css); this frontmatter records resolved semantic colors, including inherited ones.

## Colors

Charcoal surfaces step gently upward in brightness. Soft gray text avoids stark white. Teal, yellow, and raspberry retain their meanings; bright fills use dark labels, while tinted notices use pale foregrounds.

- **Primary:** pale Miku-inspired teal, with dark teal labels. Hover lightens the fill; pressing returns to the brighter base accent.
- **Secondary:** graphite controls with light gray labels.
- **Warning:** Neru-inspired yellow remains the reference hue; dark ochre notices use pale yellow text.
- **Error:** Teto-inspired raspberry lightens for filled destructive actions; muted wine notices use pale raspberry text.
- **Neutral:** canvas, surfaces, readable gray text, structural dividers, and stronger input outlines retain distinct roles.

**The Paired Foregrounds Rule.** Use `on-accent` on the bright accent, `on-accent-soft` on the tinted accent, `on-error-fill` on filled destructive actions, and `on-error` on tinted error notices. Never swap these foregrounds between surfaces.

## Typography

Inherit Nunito headings and Manrope body and controls from Cloudlight. The same weights and sizes work in both themes. Use semantic text colors instead of dimming text with opacity.

## Layout

Keep the same spacing, responsive behavior, reading measure, and control sizes. All three product contexts can use the theme; a video frame's pixels remain independent of surrounding interface chrome.

## Elevation & Depth

Use tonal layers and borders. The floating shadow changes to `0 8px 28px rgb(0 0 0 / 32%)` for genuinely floating content; ordinary controls and panels stay flat. Avoid luminous halos around panels.

## Shapes

Inherit Cloudlight's control and panel corners, badge pills, and consistent SVG strokes.

## Components

The existing `k-` components adapt automatically through semantic tokens. Inputs use raised graphite surfaces and the native dark color scheme. Focus uses pale teal. Disabled controls retain readable gray labels. Selection keeps dark teal text on pale teal. Loading, validation, hover, and pressed states retain their existing behavior.

Use the preview's **Dark mode** toggle, or open `index.html?theme=dark`. The explicit preview choice is remembered when storage is available. Product applications own their preference control and apply `data-theme` before first paint when restoring it.

## Do's and Don'ts

- Do use semantic foreground/background pairs in both themes.
- Do keep warnings and failures identifiable through text and icons.
- Do preserve the same hierarchy and task layout when switching themes.
- Don't invert the rendered page or alter media colors.
- Don't add neon glows or reduce text opacity to suggest dark mode.
