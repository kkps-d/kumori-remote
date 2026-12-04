# Kumori UI

Shared React components for Kumori web interfaces, styled with [Cirrus](../../aesthetics/DESIGN.md). Base UI owns interactive behavior; this package owns the design and reusable presentation.

## Setup

This private source package is part of the root npm workspace. Run `npm ci` at the repository root. Consumers need React 19 and a bundler that handles TypeScript and CSS.

```tsx
import { LinkButton, ThemeProvider, ThemeToggle } from "@kumori/ui";
import "@kumori/ui/styles.css";

<ThemeProvider>
  <ThemeToggle />
  <LinkButton href="#get-started">Find your setup</LinkButton>
</ThemeProvider>;
```

Load the stylesheet once at the application entry. It includes the canonical tokens and licensed local fonts directly from `aesthetics`; there is no duplicate palette.

## Components

- `Button` and `LinkButton`: primary, secondary, and quiet variants; buttons also support danger. Links retain native navigation semantics.
- `Brand`, `Container`, and `Badge`: shared branding, content width, and neutral metadata.
- `ThemeProvider` and `ThemeToggle`: light/dark switching, persistence, and recovery when storage is blocked.
- `Tabs`, `TabsList`, `Tab`, and `TabPanel`: Base UI tabs with Cirrus styling and automatic activation on arrow-key focus.
- `DisclosureGroup` and `Disclosure`: Base UI accordion behavior with labeled triggers and themed focus.

## Known limits

This is an initial component set, grown from the landing page. It is not a published package and has no standalone distribution build. Its stylesheet includes a global reset, heading defaults, and font declarations; consumers should adopt those deliberately. Restore the saved theme before paint as shown in `landing/index.html`. Front desk and streaming-client adoption are deferred.

Run `npm test` at the root for integration checks through the landing consumer. See [architecture](docs/architecture.md) for boundaries and extension guidance.
