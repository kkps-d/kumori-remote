# Crest brand assets

Use [Crest](crest.svg) for product marks and as the source for cloud paths in the [favicon](favicon.svg), [app icon](app-icon.svg), and [Duplex banner](readme-banner.svg). Keep the SVGs self-contained so they work as standalone images. The DynaPuff wordmark, weight 500, stays unchanged.

[Fold](fold.svg) is historical artwork; do not use it for new product surfaces. See [provenance](provenance.json) for both designs.

## Duplex (B2)

The banner uses navy `#101c35`, foreground `#f0f7fb`, and a left-to-right wave gradient: `#5980ff` (0%), `#9a88ff` (25%), `#c299ff` (50%), `#599dff` (75%), `#53f6f6` (100%). Shared CSS exposes these through `--color-brand-surface`, `--color-on-brand-surface`, `--color-brand-wave-*`, and `--gradient-brand-wave` in [tokens.css](../tokens.css). The app icon uses its own approved violet/blue/cyan gradient; preserve that asset.

Use the wave gradient for decorative marketing accents on landing pages. Keep the Cirrus neutral surfaces and semantic action/status colors. Use `--color-brand` for monochrome product marks: dark ink in light mode and pale ink in dark mode. Keep translucent artwork headers legible over their underlying images.

Wave stops contrast with white at only 1.32:1–3.53:1: do not use them as normal text on white, and do not rely on the gradient for essential boundaries or focus indicators. Solid wave stops contrast with navy at 4.81:1–12.81:1; foreground on navy is 15.65:1. Recheck actual rendered foreground/background pairs, both themes, keyboard focus, and Crest's wave gap at favicon and compact header sizes. Keep marks decorative beside the accessible Kumori name.

## Future apps

Use [app-icon.svg](app-icon.svg) as the source for future installable apps. When an app gains installation support, provide its platform-sized icons and manifest or native icon bundle, including maskable safe areas where required.
