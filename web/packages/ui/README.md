# Kumori UI

Shared React components for Kumori web interfaces, styled with [Cirrus](../../aesthetics/DESIGN.md). Base UI owns interactive behavior; this package owns the design and reusable presentation.

## Setup

This private source package is part of the `web/` npm workspace. Run `npm ci` from `web/`. Consumers need React 19 and a bundler that handles TypeScript and CSS.

```tsx
import { LinkButton, ThemeProvider, ThemeToggle } from "@kumori/ui";
import "@kumori/ui/styles.css";

<ThemeProvider>
  <ThemeToggle />
  <LinkButton href="#get-started">Find your setup</LinkButton>
</ThemeProvider>;
```

Load the stylesheet once at the application entry. It includes the canonical tokens and licensed local fonts directly from `aesthetics`; there is no duplicate palette.

The viewer consumes this package from a separate npm workspace. Install both workspaces as described in the [client setup](../../../web-stream-client/README.md). Keep the viewer’s Vite deduplication so linked components use the same React instance as their consumer.

Apply compact density explicitly to portaled select popups. Restore the saved theme before paint as shown in [the landing entry](../../landing/index.html).

Run `npm test` from `web/` and `npm run test:browser` from `web-stream-client/` when changing behavior shared by both consumers.

Use the controlled `Switch` for binary settings: `<Switch aria-label="Setting name" checked={enabled} onCheckedChange={setEnabled} disabled={unavailable} />`. Give every switch an accessible label; state and persistence belong to its caller.
