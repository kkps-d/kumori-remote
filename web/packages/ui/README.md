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

## Components

- `Button` and `LinkButton`: primary, secondary, and quiet variants; buttons also support danger, `icon`, `compact`, and `compact-icon` sizes. Links retain native navigation semantics.
- `Brand`, `Container`, and `Badge`: shared branding, content width, and neutral metadata. Badges also support `size="compact"`.
- `ThemeProvider` and `ThemeToggle`: light/dark switching, persistence, and recovery when storage is blocked. `iconOnly` keeps the toggle's accessible name while hiding its visible label.
- `Input`, `Label`, `Select` parts, and `Notice`: labeled fields, selected choices, validation, and semantic notices.
- `DropdownMenu`, `Popover`, `Tooltip`, and `Dialog` parts: Base UI behavior, Cirrus styling, portals, and constrained popups. Controls retain refs, state-aware class names, and Base UI props.

Use `density="compact"` on menu, popover, dialog, and select popup/trigger components for dense interfaces. Compact controls use 32px minimum height and 8px corners; coarse pointers retain 44px targets. Portaled select popups need their own density prop. Standard controls remain 48px. Menu group labels use heavier uppercase heading text to distinguish them from options.

Compact floating surfaces use 12px corners. Dropdown item corners subtract the 4px inset and 1px paper border, keeping highlights concentric with the outer surface.

`DropdownMenuContent`, `SelectContent`, and `PopoverContent` share positioning props: `side`, `align`, `sideOffset`, `alignOffset`, `anchor`, `positionMethod`, `collisionBoundary`, `collisionPadding`, `collisionAvoidance`, and `sticky`. Defaults are bottom/start with an 8px offset and viewport inset. Start flips to end when needed; requested end flips to start. Side placement flips too, and the popup shifts into view if neither alignment fits. Selects default to opening outside the trigger; `alignItemWithTrigger` can opt into overlapping placement.

```tsx
<SelectContent density="compact" side="bottom" align="end" sideOffset={6} alignOffset={0} />
```

Popup surfaces use a visible input-border edge in both themes, including nested selects over a raised settings panel.

- `Tabs`, `TabsList`, `Tab`, and `TabPanel`: Base UI tabs with Cirrus styling and automatic activation on arrow-key focus.
- `DisclosureGroup` and `Disclosure`: Base UI accordion behavior with labeled triggers and themed focus.

## Motion

Shared popups fade and scale from their trigger; dialogs fade and settle into place. Disclosures expand with their chevrons, tab selection moves between controls, and choice indicators, theme icons, and new notices transition briefly. Regular buttons retain background hover feedback only. Theme changes use a 200ms page crossfade through the View Transition API. Repeated toggles replace the previous transition; reduced motion and unsupported browsers switch immediately. Theme choices are persisted before snapshot capture so immediate reloads retain them.

Motion uses the canonical 120ms/200ms durations and easing. Reduced motion applies state changes immediately; touch popups fade at full size to preserve target dimensions. Notice height transitions use intrinsic-size interpolation where supported, with a fade fallback. Selected tabs retain their fill before JavaScript measures the moving indicator.

## Known limits

The package is used by the landing pages and full streaming viewer. It is not published and has no standalone distribution build. Its stylesheet includes a global reset, heading defaults, and font declarations; consumers should adopt those deliberately. Restore the saved theme before paint as shown in `landing/index.html`. Front-desk adoption remains deferred.

Run `npm test` from `web/` and `npm run test:browser` from `web-stream-client/` for integration checks through both consumers. See [architecture](docs/architecture.md) for boundaries and extension guidance.
