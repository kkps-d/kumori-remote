---
name: Kumori Cirrus
description: Space and presence through generous type and open resource planes.
colors:
  canvas: "#edf0ef"
  surface: "#fafbfa"
  surface-muted: "#e0e6e3"
typography:
  headline:
    fontFamily: '"Fredoka", "Nunito", sans-serif'
    fontSize: "clamp(2.25rem, 4.2vw, 3.75rem)"
    fontWeight: 500
    lineHeight: 1.08
    letterSpacing: "-0.025em"
rounded:
  control: "0.75rem"
  panel: "1rem"
spacing:
  app-padding: "2.5rem"
---

# Design System: Kumori Cirrus

## Overview

**Creative North Star: "Open planes"**

Space and presence through generous type and open resource planes. This is one complete direction for the front desk, streaming client, and landing typography. The [shared contract](../DESIGN.md) supplies semantic state colors, Manrope operation, controls, and accessibility.

**Key Characteristics:**

- Open planes.
- Cloud-gray planes with restrained teal actions.
- Rounded headings; readable operational text.

## Colors

The frontmatter records the light-theme neutral planes from [tokens.css](tokens.css). Primary, warning, error, text, borders, and foreground pairs are inherited from the [shared contract](../DESIGN.md#colors).

### Neutral

Canvas is the outer ground; surface is the working plane; surface-muted separates supporting regions. Accent meaning stays shared.

For `:root[data-variant="cirrus"][data-theme="dark"]`:

| CSS token               | Dark value |
| ----------------------- | ---------- |
| `--color-canvas`        | `#1d2524`  |
| `--color-surface`       | `#26312e`  |
| `--color-surface-muted` | `#303e39`  |

## Typography

**Display Font:** Fredoka (500); fallback stack is normative in the frontmatter. **Body Font:** inherited Manrope (450).

The headline token is the workspace title. Major landing type uses the shared fluid display size and leading; operational section titles, resource-list names, facts, and controls use Manrope.

**The Open planes Rule.** One generous heading leads; supporting content stays quiet and aligned.

## Layout

An open selected-resource plane sits beside the library in a 1.15:0.85 grid with a 2.5rem gap. Space separates the two jobs; the selected resource is not enclosed in another card. Desktop interior padding is the frontmatter app-padding token; shared mobile padding becomes 1.25rem at 760px and 16px at 440px. Default controls are 3rem (48px) tall.

## Elevation & Depth

Workspaces use borders and tonal planes at rest. The inherited floating shadow remains available to the shared session dock; it is not applied to every container.

## Shapes

Controls and outer panels use the frontmatter radii. Resource choices retain the shared 0.75rem corners. Status badges retain the shared pill shape.

## Components

The selected source leads with a large line icon, a status badge, its name, facts, and the connection action. Search and filter belong to the adjacent library. Button, field, notice, status, focus, and disabled behavior follow the [shared components](../DESIGN.md#components). The comparison selector and its chrome are development tools, not this system’s product components.

## Do's and Don'ts

- **Do** preserve this direction’s type, density, neutral planes, and control geometry together.
- **Do** keep shared teal action, yellow warning, and raspberry error meanings in both themes.
- **Don't** spread the heading face into data, form labels, or controls.
- **Don't** treat simulated resource or connection content as live infrastructure.
