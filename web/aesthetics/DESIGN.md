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

# Kumori Cirrus

Use the Fold cloud symbol with the DynaPuff wordmark. Reserve DynaPuff for that wordmark. Use Fredoka for headings and Manrope for reading and controls.

Keep the page and header on a continuous neutral ground. Use Fjord blue for primary actions and a filled accent surface for the selected resource. Keep readiness neutral and label it explicitly. Pair primary, selected, and error surfaces with their corresponding foreground tokens in both themes.

Light is the default. Keep streamed video colors independent of the interface theme. Preserve keyboard focus, touch targets, and reduced-motion behavior when adapting controls. Use the shared React components for interactive behavior.

Use [tokens.css](tokens.css) for runtime values in both themes. See [the README](README.md) for static integration.
