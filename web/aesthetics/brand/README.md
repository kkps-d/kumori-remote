# Fold brand assets

Fold is the approved Kumori cloud symbol: one filled silhouette with a curved negative-space fold. It is paired with the existing DynaPuff 500 wordmark. The wordmark’s font, weight, size, and tracking are unchanged.

- `fold.svg` is the canonical, transparent, single-color 64×64 symbol.
- `favicon.svg` shares its geometry and sets readable light/dark browser inks.
- `readme-banner.svg` is the full-width root README banner. It combines the canonical Fold geometry, DynaPuff 500 wordmark on a fixed light Cirrus canvas. The wordmark is outlined from the local font using HarfBuzz, so it renders without installed fonts, external resources, or raster images. The foreground symbol and 144px wordmark are optically aligned, with the symbol centered against the visual weight of the lettering. The 1280×360 viewBox scales to the README width; the enlarged tonal Fold is decorative. Preserve the accessible title/description when editing.
- The prior candidates remain in `../logo-study/` as the decision record; Fold was option C.

Use the symbol in `--color-brand`, without an outline or a background inside the cutout. Both the shared React `Brand` and static reference use the SVG as a CSS mask; this preserves one geometry source while inheriting the current theme’s ink. An inline SVG or external SVG reference can also use `currentColor`.

The shared lockup retains its 28px mark and 24px wordmark. The favicon is sourced from this folder by both the static reference and Vite’s HTML asset pipeline. Generic cloud pictograms elsewhere in the interface are separate from the brand symbol.

The symbol was authored directly as SVG and selected from the five original proposals. No generated illustration or third-party logo artwork is used. Keep the favicon’s path and transform synchronized with `fold.svg` when making future geometry changes.
