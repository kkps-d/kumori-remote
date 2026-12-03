---
name: Kumori Cumulus
description: Sculptural cloud headings above a disciplined centered library.
colors:
  canvas: "#e5e8e6"
  surface: "#f3f6f3"
  surface-muted: "#d9e0da"
typography:
  headline:
    fontFamily: '"DynaPuff", "Nunito", sans-serif'
    fontSize: "clamp(2rem, 4vw, 3.5rem)"
    fontWeight: 500
    lineHeight: 1.08
    letterSpacing: "-0.025em"
rounded:
  control: "999px"
  panel: "1rem"
spacing:
  app-padding: "2.5rem"
---

# Design System: Kumori Cumulus

## Overview

**Creative North Star: "One expressive voice"**

Sculptural cloud headings above a disciplined centered library. This is one complete direction for the front desk, streaming client, and landing typography. The [shared contract](../DESIGN.md) supplies semantic state colors, Manrope operation, controls, and accessibility.

**Key Characteristics:**

- One expressive voice.
- Cloud-gray planes with restrained teal actions.
- Rounded headings; readable operational text.

## Colors

The frontmatter records the light-theme neutral planes from [tokens.css](tokens.css). Primary, warning, error, text, borders, and foreground pairs are inherited from the [shared contract](../DESIGN.md#colors).

### Neutral

Canvas is the outer ground; surface is the working plane; surface-muted separates supporting regions. Accent meaning stays shared.

For `:root[data-variant="cumulus"][data-theme="dark"]`:

| CSS token               | Dark value |
| ----------------------- | ---------- |
| `--color-canvas`        | `#252923`  |
| `--color-surface`       | `#2e362c`  |
| `--color-surface-muted` | `#3b4638`  |

## Typography

**Display Font:** DynaPuff (500); fallback stack is normative in the frontmatter. **Body Font:** inherited Manrope (450).

The headline token is the workspace title. Major landing type uses the shared fluid display size and leading; operational section titles, resource-list names, facts, and controls use Manrope. The front-desk title uses the font’s width axis at 92.

**The One expressive voice Rule.** Use the puffy face for major headings, with clean sans serif controls underneath.

## Layout

The resource library is centered within 52rem; its search and filter row stays within 36rem. Generous margins anchor the expressive title. At 440px the selection summary and connection action take full width. Desktop interior padding is the frontmatter app-padding token; shared mobile padding becomes 1.25rem at 760px and 16px at 440px. Default controls are 3rem (48px) tall.

## Elevation & Depth

Workspaces use borders and tonal planes at rest. The inherited floating shadow remains available to the shared session dock; it is not applied to every container.

## Shapes

Controls and outer panels use the frontmatter radii. Pill actions coexist with restrained 0.75rem resource rows and 1rem selection-strip corners. Status badges retain the shared pill shape.

## Components

Resource rows are at least 5.75rem high, with 1rem names and 2rem line icons. The soft-accent selection strip gathers the chosen resource and pill connection action. Button, field, notice, status, focus, and disabled behavior follow the [shared components](../DESIGN.md#components). The comparison selector and its chrome are development tools, not this system’s product components.

## Do's and Don'ts

- **Do** preserve this direction’s type, density, neutral planes, and control geometry together.
- **Do** keep shared teal action, yellow warning, and raspberry error meanings in both themes.
- **Don't** spread the heading face into data, form labels, or controls.
- **Don't** treat simulated resource or connection content as live infrastructure.
