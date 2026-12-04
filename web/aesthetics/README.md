# Kumori Cirrus

The selected shared design system for the streaming client, front desk, and future landing page. Neutral gray light/dark backgrounds and a continuous top bar support blue identity, actions, and bold resource selection. Fredoka carries headings, Manrope reading and controls, and DynaPuff only the Kumori wordmark.

Open [index.html](./index.html) directly, or run `python3 -m http.server 4174 --directory web/aesthetics` from the repository root. The four tabs demonstrate front desk, streaming, landing typography, and foundations. [All tab screenshots](./exports/index.html) pair light/dark captures for remote review.

## Logo

[Fold](brand/fold.svg) is the selected cloud symbol, paired with the unchanged DynaPuff wordmark. [Brand assets](brand/README.md) document the SVG and shared favicon. The [logo study](logo-study/README.md) preserves the five proposals and selection record.

## Files

- `tokens.css`: semantic colors, type, spacing, geometry, and both themes.
- `components.css`: framework-independent primitives and shared product patterns.
- `index.html`, `preview.css`, `preview-theme.js`, `preview.js`: interactive reference and simulated states.
- `DESIGN.md`, `DESIGN-dark.md`, `.impeccable/design.json`: canonical guidance and component snippets.
- `docs/usage.md`, `docs/verification.md`: integration and verification.
- `fonts/`: self-hosted fonts with their Open Font Licenses.
- `exports/`: high-resolution browser captures and review gallery.

## Known limits

This is a standalone CSS system and static reference, not production application integration. Resources and streams are illustrative; forms do not store or send data. Only the theme choice is remembered. JavaScript is required for interactive examples; the design guide remains available without it.

## History

The combined neutral version is the sole selected system; primary buttons use Fjord blue. All color alternatives and comparison infrastructure were removed. The original Cloudlight system remains recoverable in commit `78da78b`, and the earlier layout alternatives in `3cc781f`. This is the approved canonical design system.
