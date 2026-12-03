---
name: Kumori variant foundations
description: Five cloud systems sharing one semantic operating language.
colors:
  primary: "#076e68"
  primary-hover: "#085750"
  primary-active: "#083b38"
  on-primary: "#ffffff"
  text: "#293535"
  text-secondary: "#526161"
  text-muted: "#526161"
  border: "#ccd2d2"
  input-border: "#7f8d8d"
  surface-raised: "#ffffff"
  secondary: "#e2e6e6"
  secondary-hover: "#ccd2d2"
  on-secondary: "#3d4a4a"
  accent-soft: "#e4f5f2"
  on-accent-soft: "#083b38"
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
  disabled: "#e2e6e6"
  on-disabled: "#526161"
typography:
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
  operational-title:
    fontFamily: '"Manrope", system-ui, sans-serif'
    fontSize: "1.125rem"
    fontWeight: 700
    lineHeight: 1.4
rounded:
  resource: "0.75rem"
  pill: "999px"
spacing:
  1: "0.25rem"
  2: "0.5rem"
  3: "0.75rem"
  4: "1rem"
  5: "1.25rem"
  6: "1.5rem"
components:
  button-primary:
    backgroundColor: "{colors.primary}"
    textColor: "{colors.on-primary}"
    typography: "{typography.label}"
    padding: "0.5rem 1.25rem"
  button-secondary:
    backgroundColor: "{colors.secondary}"
    textColor: "{colors.on-secondary}"
    typography: "{typography.label}"
    padding: "0.5rem 1.25rem"
  button-quiet:
    backgroundColor: "transparent"
    textColor: "{colors.text-secondary}"
    typography: "{typography.label}"
    padding: "0.5rem 1.25rem"
  button-danger:
    backgroundColor: "{colors.error}"
    textColor: "{colors.on-error-fill}"
    typography: "{typography.label}"
    padding: "0.5rem 1.25rem"
---

# Design System: Kumori variant foundations

## Overview

**Creative North Star: "Five cloud systems, one operating language"**

Cloud-gray working planes give Kumori a calm shared identity. Teal identifies action, yellow signals warning, and raspberry explains failure. Each direction changes heading voice, density, geometry, and workspace organization while keeping operation familiar.

This contract records reusable runtime foundations. [Cirrus](cirrus/DESIGN.md), [Stratus](stratus/DESIGN.md), [Nimbus](nimbus/DESIGN.md), [Current](current/DESIGN.md), and [Cumulus](cumulus/DESIGN.md) own their neutral planes, heading tokens, and shape overrides. It does not replace the baseline Cloudlight system.

**Key Characteristics:**

- Cloud-gray planes with restrained semantic accents.
- Rounded major headings and readable Manrope operation.
- Explicit state labels, visible focus, and paired dark-theme colors.

## Colors

The frontmatter records common resolved light values. Direction files own canvas, surface, and muted surface; Nimbus also overrides secondary. Values come from the baseline tokens plus variant overrides, not the development comparison chrome.

### Primary

Primary teal fills connection and save actions; hover and active deepen it. Soft teal identifies selection and positive state, with words and icons distinguishing their meanings.

### Secondary

Secondary gray supports alternative actions. Yellow is reserved for warnings, including unavailable sources and unstable connections.

### Tertiary

Raspberry marks errors, field validation, and destructive actions. Soft error surfaces retain their dedicated foreground pair.

### Neutral

Text, secondary text, borders, raised fields, and disabled pairs are shared. The five neutral grounds remain direction-specific.

For `:root[data-variant][data-theme="dark"]`, including inherited dark baseline roles:

| Role                                   | Dark value                                    |
| -------------------------------------- | --------------------------------------------- |
| primary / hover / active / on-primary  | `#74d6ca` / `#c5eae4` / `#39c5bb` / `#083b38` |
| text / text-secondary / text-muted     | `#e7ebeb` / `#b4bebe` / `#a3afaf`             |
| border / input-border / surface-raised | `#465052` / `#7f8d8d` / `#2d3335`             |
| secondary / hover / on-secondary       | `#343d3f` / `#445052` / `#e2e6e6`             |
| accent-soft / on-accent-soft           | `#203b37` / `#c5eae4`                         |
| warning / warning-soft / on-warning    | `#f2c744` / `#3a3220` / `#ffecaa`             |
| error / hover / active / on-error-fill | `#e98ba4` / `#f7d2dd` / `#e56b87` / `#1f2929` |
| error-soft / on-error                  | `#3c2730` / `#f7d2dd`                         |
| success-soft / on-success              | `#203b37` / `#c5eae4`                         |
| focus / disabled / on-disabled         | `#74d6ca` / `#2d3335` / `#a3afaf`             |

**The Semantic Accent Rule.** Preserve teal action, yellow warning, and raspberry error meanings across all five directions and both themes.

## Typography

Manrope owns reading, labels, resource data, and controls. Each direction supplies its rounded heading family and weight. Global heading leading is 1.15; workspace titles use 1.08 and their direction’s fluid size; the landing display is `clamp(2.5rem, 5.5vw, 4.5rem)` at 1.05 leading. The app wordmark is 1.5rem with -0.03em tracking. Operational titles override the heading face with Manrope.

Body reading width is 66ch. Resource-list metadata uses 0.75rem, list names use 0.875rem/700, and selected facts use 0.875rem/650. Code uses the inherited `ui-monospace, "Cascadia Code", "SFMono-Regular", monospace` stack at 0.8rem/1.5.

**The Two Voices Rule.** Keep rounded character in major headings; use Manrope for operation and supporting text.

## Layout

Load `variants/tokens.css` before `variants/components.css`. Tokens import `../tokens.css`, then the five direction overrides; local font declarations and shared semantic overrides follow. Set `data-variant` and `data-theme` on the document root. Components import baseline `../components.css`, then add workspace patterns. Preserve the relative font directories.

The runtime base includes body styles, headings, selection, and focus. It is not scoped to a demo container. `comparison.css`, `boot.js`, and `app.js` are development preview behavior; do not adopt them as application layout or service logic.

Spacing follows quarter-rem steps. Direction app padding reduces to 1.25rem at 760px and 16px at 440px. Product split layouts stack at 760px; table and dock details adapt further at 440px, and source-to-browser routes become vertical stacks with a rotated connector. Default control height is 3rem, except Stratus’s 2.75rem. At 440px, workspace button horizontal padding caps at 12px; notices use 12px padding and an 8px gap. Shared resource choices have a 5rem minimum height and wrap their contents.

## Elevation & Depth

Borders and tonal surfaces carry most hierarchy. The session dock alone uses the shared floating shadow: `0 8px 28px rgb(31 41 41 / 12%)` in light and `0 8px 28px rgb(0 0 0 / 32%)` in dark. It is a soft lift over the selected preview.

State color transitions use 120ms and `cubic-bezier(0.16, 1, 0.3, 1)`. Baseline normal and entrance durations remain 200ms and 280ms. Reduced motion sets those durations to zero. The connecting route uses a 700ms linear dashed-line animation; reduced motion stops it.

## Shapes

Control and panel radii belong to the selected direction. Resource choices use the shared resource corner, except Current’s 0.5rem picker. Badges are pills. Borders are 1px; focus is a 3px outline offset by 3px. Line icons use inline SVG with rounded caps and joins, usually 1.125rem and 1.75 stroke width.

## Components

### Buttons

Primary, secondary, quiet, and danger share direction corners, label type, control height, and frontmatter padding. Primary and danger have distinct hover and active roles; secondary uses secondary-hover for both. Quiet actions gain secondary fill. Disabled actions use the disabled pair and a not-allowed cursor; busy actions use a progress cursor.

### Inputs / Fields

Fields pair visible labels with help or error text. Inputs and selects use raised fill, input-border, direction corners, control height, and 0.5rem 0.75rem padding. Invalid input gets an error border; disabled fields use the disabled pair. Focus remains the shared visible outline.

### Navigation

Tabs wrap with a 0.25rem gap. Selected tabs use the soft accent pair; hover uses secondary. Retain tab semantics and keyboard behavior in the consuming application.

### Chips

Status badges use pill corners, caption type, and 0.25rem 0.5rem padding. Neutral, positive, warning, and error pairs accompany text and inline SVG status icons. They are labels rather than actions.

### Cards / Containers

Panels use surface fill, a 1px border, direction panel corners, and 1.5rem padding. Workspace shells clip overflow at panel corners. Raised fill belongs to fields and floating docks rather than every panel.

### Resource choices and session dock

Resource choices have transparent resting fill, secondary hover, and a selected input-border plus soft-accent pair. Selected names and metadata retain contrast through inherited selected text. The dock wraps its identity and action; at 440px both take full width.

Notices use soft semantic backgrounds, paired text, and an icon beside recovery guidance. Simulated data, connection states, and media placeholders are preview content rather than a production service contract.

## Do's and Don'ts

- **Do** preserve semantic foreground/background pairs when switching themes.
- **Do** keep explicit status text, inline SVG icons, and visible keyboard focus.
- **Do** preserve the selected direction’s typography, neutral planes, and geometry together.
- **Don't** use warning or error hues as unrelated action accents.
- **Don't** apply the heading face to controls or resource metadata.
- **Don't** ship comparison controls or simulated connections as product behavior.
