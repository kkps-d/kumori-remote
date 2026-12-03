# Kumori Cirrus

The shared design system for the streaming client, front desk, and future landing page. Cirrus combines open cloud-gray planes, Fredoka headings, Manrope body and controls, and a DynaPuff Kumori wordmark. Teal identifies actions; yellow and raspberry identify warnings and errors. Light and dark themes share the same components.

## Preview and setup

Open `index.html` directly, or run this from the repository root:

```sh
python3 -m http.server 4173 --directory aesthetics --bind 127.0.0.1
```

Open [the local preview](http://127.0.0.1:4173). No install or build is needed. Fonts are local. The interactive reference requires JavaScript.

Switch among Front desk, Streaming client, Landing study, and Foundations. The **Dark mode** toggle remembers an explicit theme when browser storage is available. Deep links use `?theme=dark&context=stream`; contexts are `desk`, `stream`, `landing`, and `foundations`.

## Files

- `tokens.css`: the sole token and font source, including dark overrides.
- `components.css`: shared `k-` primitives and Cirrus workspace patterns.
- `index.html`, `preview.css`, `preview.js`, `preview-theme.js`: the interactive reference.
- [DESIGN.md](DESIGN.md) and [dark palette](DESIGN-dark.md): visual rules and resolved reference tokens.
- [Usage](docs/usage.md), [verification](docs/verification.md), and [product context](PRODUCT.md).
- `fonts/`: Manrope, Fredoka, and DynaPuff with their original SIL Open Font Licenses.

## Known limits

This is a framework-independent CSS system and static reference, not a React package or production application integration. Resource and stream examples are illustrative; form values are not stored. Only the theme choice is remembered locally. Additional writing systems and production media behavior need their own verification.

## History

Cirrus with the DynaPuff wordmark is the selected system. The earlier baseline and alternatives were removed from the working tree. Cloudlight is recoverable from commit `78da78b`; all five alternatives are recoverable from `3cc781f`.
