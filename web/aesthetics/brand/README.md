# Crest brand assets

Use [Crest](crest.svg) for product marks and as the source for cloud paths in the [favicon](favicon.svg), [light app icon](app-icon.svg), [dark app icon](app-icon-dark.svg), and [Duplex banner](readme-banner.svg). Keep the SVGs self-contained so they work as standalone images. The DynaPuff wordmark, weight 500, stays unchanged.

[Fold](fold.svg) is historical artwork; do not use it for new product surfaces. See [provenance](provenance.json) for both designs.

## Duplex (B2)

Use an aqua gradient for logo symbols and the README banner wave only: `#2795b1` (0%), `#40b1bb` (52%), `#70ccc5` (100%), against light gray `#f3f3f3`. The app and banner symbols share the diagonal gradient; the banner wave runs left to right. Near the logo and wordmark, the banner softens the aqua to `#4794a7` (0%) and `#59a5ae` (38%), returning to the base gradient at `#50babe` (68%). Keep these definitions inside the standalone SVGs, without shared CSS tokens.

Keep the existing Cirrus UI colors and unchanged wordmark. Do not use the gradient outside logo symbols and the README banner wave. The banner wordmark and app icon's lower cloud segment use solid aqua `#388c97` to preserve the wave cutout at small sizes.

These lighter aqua colors are reserved for decorative brand artwork, not body text or focus indicators. Check the wave gap at small icon sizes and preserve accessible Kumori names beside decorative marks.

## Header logos

Use transparent [crest-light.svg](crest-light.svg) and [crest-dark.svg](crest-dark.svg) beside the wordmark. The dark symbol has the app icon's brighter lower segment. Use monochrome [crest.svg](crest.svg) over artwork. Preserve accessible names and keep decorative marks hidden from assistive technology. Header appearance follows the selected app theme, with explicit light/dark/overlay variants available.

## App icon variants

Use [app-icon.svg](app-icon.svg) for light presentation and [app-icon-dark.svg](app-icon-dark.svg) for dark presentation. Both preserve the Crest geometry, spacing, and aqua gradient. The dark variant uses the Cirrus dark canvas `#242424` with a brighter `#70ccc5` lower segment. Select the asset explicitly when integrating with a platform's appearance settings.

## Future apps

Use the light and dark app icon variants as sources for future installable apps. When an app gains installation support, provide its platform-sized icons and manifest or native icon bundle, including maskable safe areas where required.
