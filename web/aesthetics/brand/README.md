# Crest brand assets

Use [Crest](crest.svg) for product marks and as the source for cloud paths in the [favicon](favicon.svg), [app icon](app-icon.svg), and [Duplex banner](readme-banner.svg). Keep the SVGs self-contained so they work as standalone images. The DynaPuff wordmark, weight 500, stays unchanged.

[Fold](fold.svg) is historical artwork; do not use it for new product surfaces. See [provenance](provenance.json) for both designs.

## Duplex (B2)

Use an aqua gradient for the app logo, banner symbol, and README banner wave only: `#2795b1` (0%), `#40b1bb` (52%), `#70ccc5` (100%), against light gray `#f3f3f3`. The app and banner symbols share the diagonal gradient; the banner wave runs left to right. Near the logo and wordmark, the banner softens the aqua to `#4794a7` (0%) and `#59a5ae` (38%), returning to the base gradient at `#50babe` (68%). Keep these definitions inside the standalone SVGs, without shared CSS tokens.

Keep the existing Cirrus UI colors, monochrome Crest marks, and unchanged wordmark. Do not use the gradient in page accents, controls, navigation, or other artwork. The banner wordmark and app icon's lower cloud segment use solid aqua `#388c97` to preserve the wave cutout at small sizes.

These lighter aqua colors are reserved for decorative brand artwork, not body text or focus indicators. Check the wave gap at small icon sizes and preserve accessible Kumori names beside decorative marks.

## Future apps

Use [app-icon.svg](app-icon.svg) as the source for future installable apps. When an app gains installation support, provide its platform-sized icons and manifest or native icon bundle, including maskable safe areas where required.
