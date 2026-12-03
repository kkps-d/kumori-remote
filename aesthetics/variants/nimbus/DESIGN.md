---
name: Kumori Nimbus
description: A composed session space with layered gray planes and anchored floating actions.
colors:
  canvas: "#e7e9ec"
  surface: "#f7f8fa"
  surface-muted: "#dce0e5"
  secondary: "#dce0e5"
typography:
  headline:
    fontFamily: '"Baloo 2", "Nunito", sans-serif'
    fontSize: "clamp(2.25rem, 4vw, 3.5rem)"
    fontWeight: 650
    lineHeight: 1.08
    letterSpacing: "-0.025em"
rounded:
  control: "0.75rem"
  panel: "1rem"
spacing:
  app-padding: "2rem"
---

# Design System: Kumori Nimbus

## Overview

**Creative North Star: "Tonal depth"**

A composed session space with layered gray planes and anchored floating actions. This is one complete direction for the front desk, streaming client, and landing typography. The [shared contract](../DESIGN.md) supplies semantic state colors, Manrope operation, controls, and accessibility.

**Key Characteristics:**

- Tonal depth.
- Cloud-gray planes with restrained teal actions.
- Rounded headings; readable operational text.

## Colors

The frontmatter records the light-theme neutral planes from [tokens.css](tokens.css). Primary, warning, error, text, borders, and foreground pairs are inherited from the [shared contract](../DESIGN.md#colors).

### Neutral

Canvas is the outer ground; surface is the working plane; surface-muted separates supporting regions. Secondary also follows the cooler gray layering.

For `:root[data-variant="nimbus"][data-theme="dark"]`:

| CSS token               | Dark value |
| ----------------------- | ---------- |
| `--color-canvas`        | `#22252b`  |
| `--color-surface`       | `#2b3038`  |
| `--color-surface-muted` | `#353d48`  |
| `--color-secondary`     | `#3b444f`  |

## Typography

**Display Font:** Baloo 2 (650); fallback stack is normative in the frontmatter. **Body Font:** inherited Manrope (450).

The headline token is the workspace title. Major landing type uses the shared fluid display size and leading; operational section titles, resource-list names, facts, and controls use Manrope.

**The Tonal depth Rule.** The session dock belongs to the selected computer and floats only over its preview.

## Layout

A 1.15:0.85 split balances the selected preview against the library. The preview is at least 20rem high; its session dock overlaps the lower edge by 2rem. At 760px the split stacks and the preview minimum becomes 17rem. At 440px, preview side padding is 16px, its title is 1.5rem, and the dock uses 12px padding and side margins. Desktop interior padding is the frontmatter app-padding token; shared mobile padding becomes 1.25rem at 760px and 16px at 440px. Default controls are 3rem (48px) tall.

## Elevation & Depth

The selected-stage dock uses the inherited floating shadow over a raised surface. Tonal separation carries the rest of the hierarchy.

## Shapes

Controls and outer panels use the frontmatter radii. Resource choices retain the shared 0.75rem corners. Status badges retain the shared pill shape.

## Components

The muted preview plane centers the resource symbol, name, platform, and status. The raised dock carries session identity and the connection action; library choices remain on the neighboring plane. Button, field, notice, status, focus, and disabled behavior follow the [shared components](../DESIGN.md#components). The comparison selector and its chrome are development tools, not this system’s product components.

## Do's and Don'ts

- **Do** preserve this direction’s type, density, neutral planes, and control geometry together.
- **Do** keep shared teal action, yellow warning, and raspberry error meanings in both themes.
- **Don't** spread the heading face into data, form labels, or controls.
- **Don't** treat simulated resource or connection content as live infrastructure.
