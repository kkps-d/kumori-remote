---
name: Kumori Current
description: Connected panes make the route from computer to browser explicit.
colors:
  canvas: "#e9eeee"
  surface: "#f7faf9"
  surface-muted: "#dce6e3"
typography:
  headline:
    fontFamily: '"Comfortaa", "Nunito", sans-serif'
    fontSize: "clamp(1.75rem, 3.3vw, 2.75rem)"
    fontWeight: 650
    lineHeight: 1.08
    letterSpacing: "-0.04em"
rounded:
  control: "0.5rem"
  panel: "0.75rem"
spacing:
  app-padding: "1.75rem"
---

# Design System: Kumori Current

## Overview

**Creative North Star: "Source and destination"**

Connected panes make the route from computer to browser explicit. This is one complete direction for the front desk, streaming client, and landing typography. The [shared contract](../DESIGN.md) supplies semantic state colors, Manrope operation, controls, and accessibility.

**Key Characteristics:**

- Source and destination.
- Cloud-gray planes with restrained teal actions.
- Rounded headings; readable operational text.

## Colors

The frontmatter records the light-theme neutral planes from [tokens.css](tokens.css). Primary, warning, error, text, borders, and foreground pairs are inherited from the [shared contract](../DESIGN.md#colors).

### Neutral

Canvas is the outer ground; surface is the working plane; surface-muted separates supporting regions. Accent meaning stays shared.

For `:root[data-variant="current"][data-theme="dark"]`:

| CSS token               | Dark value |
| ----------------------- | ---------- |
| `--color-canvas`        | `#192725`  |
| `--color-surface`       | `#243532`  |
| `--color-surface-muted` | `#304640`  |

## Typography

**Display Font:** Comfortaa (650); fallback stack is normative in the frontmatter. **Body Font:** inherited Manrope (450).

The headline token is the workspace title. At 440px and below, the front-desk title uses `clamp(1.25rem, 7vw, 2rem)` to keep its wording intact at enlarged text sizes. Major landing type uses the shared fluid display size and leading; operational section titles, resource-list names, facts, and controls use Manrope.

**The Source and destination Rule.** Make the selected computer and receiving browser explicit.

## Layout

A muted resource picker and connection pane use a 0.8:1.2 split with a 16rem picker minimum. At 1000px that minimum becomes 14rem; at 760px the panes stack. At 440px the source, connector, and destination stack in one centered column with a 1rem gap; the 3rem-square connector rotates 90 degrees to follow that vertical route. Desktop interior padding is the frontmatter app-padding token; shared mobile padding becomes 1.25rem at 760px and 16px at 440px. Default controls are 3rem (48px) tall.

## Elevation & Depth

Workspaces use borders and tonal planes at rest. The inherited floating shadow remains available to the shared session dock; it is not applied to every container.

## Shapes

Controls and outer panels use the frontmatter radii. The resource picker also uses the 0.5rem control corner. Status badges retain the shared pill shape.

## Components

The route pairs the selected computer with this browser. Its line uses the input-border role at rest and primary teal during connection or success. Only the connecting path animates; reduced motion leaves it static. Button, field, notice, status, focus, and disabled behavior follow the [shared components](../DESIGN.md#components). The comparison selector and its chrome are development tools, not this system’s product components.

## Do's and Don'ts

- **Do** preserve this direction’s type, density, neutral planes, and control geometry together.
- **Do** keep shared teal action, yellow warning, and raspberry error meanings in both themes.
- **Don't** spread the heading face into data, form labels, or controls.
- **Don't** treat simulated resource or connection content as live infrastructure.
