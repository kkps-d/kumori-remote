# Crest brand assets

Use [Crest](crest.svg) for product marks and as the source for cloud paths in the [favicon](favicon.svg), [app icon](app-icon.svg), and [Duplex banner](readme-banner.svg). Keep the SVGs self-contained so they work as standalone images. The DynaPuff wordmark, weight 500, stays unchanged.

[Fold](fold.svg) is historical artwork; do not use it for new product surfaces. See [provenance](provenance.json) for both designs.

## Duplex (B2)

Use one violet → blue → teal gradient for the app logo and README banner wave only: `#7653bf` (0%), `#326bb6` (52%), `#087f89` (100%), against light gray `#f3f3f3`. The icon runs diagonally; the banner wave runs left to right. Keep these definitions inside the standalone SVGs, without shared CSS tokens.

Keep the existing Cirrus UI colors, monochrome Crest marks, and unchanged wordmark. Do not use the gradient in page accents, controls, navigation, or other artwork. The banner wordmark and app icon's lower cloud segment use dark ink `#193e50` to preserve the wave cutout at small sizes.

The solid gradient stops contrast with the light background at more than 4:1. They are decorative artwork colors, not text or focus colors. Check the wave gap at small icon sizes and preserve accessible Kumori names beside decorative marks.

## Future apps

Use [app-icon.svg](app-icon.svg) as the source for future installable apps. When an app gains installation support, provide its platform-sized icons and manifest or native icon bundle, including maskable safe areas where required.
