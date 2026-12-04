# Fold brand assets

Fold is the approved Kumori cloud symbol: one filled silhouette with a curved negative-space fold. It is paired with the existing DynaPuff 500 wordmark. The wordmark’s font, weight, size, and tracking are unchanged.

- `fold.svg` is the canonical, transparent, single-color 64×64 symbol.
- `favicon.svg` shares its geometry and sets readable light/dark browser inks.
- The prior candidates remain in `../logo-study/` as the decision record; Fold was option C.

Use the symbol in `--color-brand`, without an outline or a background inside the cutout. Both the shared React `Brand` and static reference use the SVG as a CSS mask; this preserves one geometry source while inheriting the current theme’s ink. An inline SVG or external SVG reference can also use `currentColor`.

The shared lockup retains its 28px mark and 24px wordmark. The favicon is sourced from this folder by both the static reference and Vite’s HTML asset pipeline. Generic cloud pictograms elsewhere in the interface are separate from the brand symbol.

The symbol was authored directly as SVG and selected from the five original proposals. No generated illustration or third-party logo artwork is used. Keep the favicon’s path and transform synchronized with `fold.svg` when making future geometry changes.
