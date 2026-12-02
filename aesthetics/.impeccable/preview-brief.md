# Design-system preview

Mode: Read, with interactive Operate examples. This is a local reference artifact, not a production app or landing page.

## Direction contract

THESIS: Cloud-gray structure and soft headings make a technical streaming product approachable. A reference workspace shows reusable decisions beside a working session example.

OWN-WORLD: Restrained neutral ground (#EFF1F1), near-white surfaces, deep gray text, Miku-inspired teal actions, Neru-inspired yellow warnings, and Teto-inspired raspberry errors. Nunito headings and Manrope controls. The signature is the contrast between soft, rounded headings and precise app controls.

STORY: Understand the system, inspect semantic colors and typography, then try controls and a simulated streaming connection. All session data is clearly illustrative.

FIRST VIEWPORT: A gray navigation rail anchors a broad reference area. A compact title and introduction lead into a substantial front-desk example and four palette swatches. Primary action: connect in the example. Mobile puts navigation in a wrapping top region and stacks the reference sections.

FORM: Code-first reference workspace. Seed unavailable: the context launcher failed because its engine is not installed and cannot create its cache directory. Per the skill's first-failure fallback, no launcher retry or catalog roll was attempted. The user's detailed palette and typography brief governs the work.

FINISH: unreviewed and undocumented is unfinished; this build ends with the finish review, the verdict, DESIGN.md, and every shipping raster carrying its provenance

## Scope

CSS tokens and canonical components; self-hosted fonts; documentation for app and landing-page usage; a responsive, accessible, dependency-free preview. No production app integration, backend, final logo, character artwork, or full landing page.

## Dark variant extension

The user requested an optional dark mode after the initial system. Keep the same composition, type, geometry, and semantic roles. Graphite neutral layers replace pale surfaces; lighter teal and raspberry button fills use dark foregrounds, while soft state notices use pale text. Light stays the default. The preview provides an explicit persistent toggle and direct theme URLs; all three contexts share the selected theme.

## Verification

Inspect desktop and mobile renders. Check semantic contrast, keyboard focus, reduced motion, overflow, forms, and simulated connection states. Serve only preview assets during checks; this development brief must not be delivered to the browser.
