# Variant verification

Checked on 2026-12-03 in headless Google Chrome using Playwright and axe-core. This is a static reference; no application build is needed.

## Checked matrix

- All five directions, both light and dark.
- Front desk at 1440, 768, 390, and 320px; all four contexts at 320px.
- All four contexts at 320px with 200% root text size.
- WCAG 2 A/AA and WCAG 2.1 A/AA axe rules in every direction/theme/context at desktop and narrow width: 80 scans.
- No horizontal document overflow, script errors, or missing runtime assets in the tested matrix.

## Behavior

Each direction was exercised through search, no-results recovery, filtering, resource selection, offline connection prevention, loading, successful simulation, ending, audio mute, settings, interruption and retry, invalid and valid form submission, and safe rendering of special characters.

Context tabs support arrows, Home, and End. Focus remains visible and search retains its caret while results change. Theme changes update the URL and persist locally when storage is available. Reduced motion stops the connection-route animation. No live infrastructure is contacted.

## Render review

Desktop and mobile captures show distinct workspace structures and heading voices rather than palette-only variations. Enlarged-text inspection found excessive inner padding in Nimbus's dock and the foundations palette. The correction caps narrow insets, stacks narrow table actions, allows swatches to reflow according to available text space, and keeps the active direction visible in the horizontal selector.

Independent finish review returned `ship` for Cirrus, Stratus, and Nimbus. Current/Cumulus review requested a vertical narrow connection route and active-selector visibility after text resizing. Both were corrected and scored resolved, with `ship` covering those fixes. Additional checks verify selected-link visibility for all ten direction/theme pairs at 200% text, whole-word Current headings, and a single-column connection route. Direct-file loading and theme/direction switching with blocked browser storage also passed.

## Limits

The Impeccable engine remained unavailable under the session's first-failure fallback. Its catalog, detector, and screenshot launcher could not run; direct source review and Chrome captures supplied evidence. Automated checks are not complete WCAG certification. Real touch hardware, screen readers, Safari, Firefox, forced colors, additional writing systems, and live WebRTC remain untested. These variants do not migrate production app modules.
