---
name: Kumori Stratus
description: A compact resource console with aligned rows and clear edges.
colors:
  canvas: "#e8eced"
  surface: "#f6f8f9"
  surface-muted: "#dbe1e3"
typography:
  headline:
    fontFamily: '"Nunito", sans-serif'
    fontSize: "clamp(1.75rem, 3vw, 2.5rem)"
    fontWeight: 780
    lineHeight: 1.08
    letterSpacing: "-0.03em"
rounded:
  control: "0.375rem"
  panel: "0.75rem"
spacing:
  app-padding: "1.5rem"
---

# Design System: Kumori Stratus

## Overview

**Creative North Star: "Precision and rhythm"**

A compact resource console with aligned rows and clear edges. This is one complete direction for the front desk, streaming client, and landing typography. The [shared contract](../DESIGN.md) supplies semantic state colors, Manrope operation, controls, and accessibility.

**Key Characteristics:**

- Precision and rhythm.
- Cloud-gray planes with restrained teal actions.
- Rounded headings; readable operational text.

## Colors

The frontmatter records the light-theme neutral planes from [tokens.css](tokens.css). Primary, warning, error, text, borders, and foreground pairs are inherited from the [shared contract](../DESIGN.md#colors).

### Neutral

Canvas is the outer ground; surface is the working plane; surface-muted separates supporting regions. Accent meaning stays shared.

For `:root[data-variant="stratus"][data-theme="dark"]`:

| CSS token               | Dark value |
| ----------------------- | ---------- |
| `--color-canvas`        | `#1b2226`  |
| `--color-surface`       | `#242e33`  |
| `--color-surface-muted` | `#2d393f`  |

## Typography

**Display Font:** Nunito (780); fallback stack is normative in the frontmatter. **Body Font:** inherited Manrope (450).

The headline token is the workspace title. Major landing type uses the shared fluid display size and leading; operational section titles, resource-list names, facts, and controls use Manrope.

**The Precision and rhythm Rule.** Compact spacing preserves 44px actions and readable labels.

## Layout

A 13rem filter rail sits beside the resource table. The rail narrows to 11rem at 1000px; the type column hides there. The workspace stacks at 760px. At 440px the table becomes resource blocks with its semantic header visually hidden. Desktop interior padding is the frontmatter app-padding token; shared mobile padding becomes 1.25rem at 760px and 16px at 440px. Default controls are 2.75rem (44px) tall.

## Elevation & Depth

Workspaces use borders and tonal planes at rest. The inherited floating shadow remains available to the shared session dock; it is not applied to every container.

## Shapes

Controls and outer panels use the frontmatter radii. Resource choices retain the shared 0.75rem corners. Status badges retain the shared pill shape.

## Components

Resource names, platform details, status, and selection occupy aligned columns. The selected-resource action strip follows the table; selection and connection remain separate controls. Button, field, notice, status, focus, and disabled behavior follow the [shared components](../DESIGN.md#components). The comparison selector and its chrome are development tools, not this system’s product components.

## Do's and Don'ts

- **Do** preserve this direction’s type, density, neutral planes, and control geometry together.
- **Do** keep shared teal action, yellow warning, and raspberry error meanings in both themes.
- **Don't** spread the heading face into data, form labels, or controls.
- **Don't** treat simulated resource or connection content as live infrastructure.
