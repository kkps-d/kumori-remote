# Kumori aesthetics

Cloudlight is the shared design system for the streaming client, front desk, and future landing page: cloud-gray light and graphite dark surfaces, a teal accent, yellow warnings, raspberry errors, and softly rounded headings.

## Preview

[Explore five ambitious alternatives](variants/index.html): Cirrus, Stratus, Nimbus, Current, and Cumulus. Each includes light/dark modes and working product examples; Cloudlight remains the baseline.

Open `index.html` in a browser. No install or build is required. All fonts and assets are local, and the preview works offline.

Use **Dark mode** at the top of the preview to switch themes. Light is the default; an explicit choice is remembered when browser storage is available. Add `?theme=dark` or `?theme=light` to preview either variant directly.

Or serve this folder locally:

```sh
python3 -m http.server 4173 --directory aesthetics --bind 127.0.0.1
```

Open [the local preview](http://127.0.0.1:4173). Run the command from the repository root. Only use this general-purpose server locally: it also exposes the reference documentation and development files.

## Contents

- `tokens.css`: color primitives and semantic roles, fonts, type scale, spacing, shapes, and motion.
- `components.css`: reusable `k-` buttons, fields, badges, notices, panels, and tabs, plus base styles.
- `index.html`, `preview.css`, `preview.js`, `preview-theme.js`: responsive reference, theme switching, and examples for all three contexts with simulated connection, loading, error, and form states.
- [DESIGN.md](DESIGN.md): design decisions and machine-readable reference tokens.
- [Dark variant](DESIGN-dark.md): dark palette and theme-specific guidance.
- [Usage guide](docs/usage.md): integration, state semantics, accessibility, and context-specific guidance.
- [Product context](PRODUCT.md): source facts, confirmed scope, and open decisions.
- `fonts/`: self-hosted Nunito and Manrope variable fonts, with their SIL Open Font Licenses.

## Known limits

These are framework-independent CSS foundations, not a React component package. The product modules have not been migrated to the system. The previews are illustrative and do not connect to services. Demo form preferences are not persisted; only the theme choice is remembered locally. The cloud mark is provisional. Font coverage is Latin, Cyrillic, Vietnamese, and, for Manrope, Greek; additional writing systems need a deliberate fallback and testing.

## Maintenance

Treat `tokens.css` as the runtime source of truth. Update the design reference and preview when changing shared tokens. Keep preview-only layout out of product modules. See [verification notes](docs/verification.md) for the checks run on this version.
