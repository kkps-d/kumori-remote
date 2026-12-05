# Using Cirrus

Import `tokens.css` before `components.css`, keeping their relative `fonts/` directory intact. Set `data-theme="dark"` on the document root before paint when restoring dark mode. Without it, the light theme applies.

## Typography

| Role                 | Family   | Weight                |
| -------------------- | -------- | --------------------- |
| Major headings       | Fredoka  | 500                   |
| Reading and controls | Manrope  | 450 body / 650 labels |
| Kumori wordmark only | DynaPuff | 500                   |

Keep the wordmark face out of headings and controls. Font families and weights have dedicated tokens.

## Branding

Use `brand/fold.svg` for the selected cloud symbol and keep the DynaPuff 500 wordmark unchanged. The filled cloud has transparent negative space; do not add an outline or fill its fold. Shared `Brand` and `.app-brand-mark` render the canonical SVG as a mask in `--color-brand`. The 28px mark remains paired with the 24px wordmark. Use `brand/favicon.svg` for browser icons; it shares the same geometry and adapts its ink to the browser’s light/dark preference.

## Color and surfaces

Use neutral canvas, surface, raised, and muted roles for page and supporting planes in both themes. The page and top bar share a continuous ground without a divider or enclosing workspace frame. Use ordinary quiet and secondary buttons in the header, with the same component state rules as other controls.

Primary buttons use Fjord blue with paired on-primary text, hover, and active roles. Brand, heading, and icon roles are explicit. The selected resource uses the accent-soft/on-accent-soft pair with selected-border; its full blue field is deliberate emphasis rather than a page tint. Readiness stays neutral and labeled. Keep warning/error messages paired with their semantic foregrounds, icons, and recovery text.

Use complete foreground/background pairs; primitive colors are not interchangeable semantic roles. Preserve visible keyboard focus and the root color-scheme in each theme.

## Layout and behavior

The front desk uses an open 1.15:0.85 selected-resource/library grid and stacks at 760px. Standard product controls retain 48px minimum height, 12px corners, and wrapping labels. The streaming viewer opts into shared compact controls: 32px minimum height and 8px corners, with 44px coarse-pointer targets. The top bar wraps at 1000px; the wordmark stays on one line. At 440px the page shell narrows its padding, actions expand, and the connection route becomes vertical. See the canonical guide for exact component values.

The reference hides the duplicate specimen app bar because its page header already owns branding and navigation. This preview-only arrangement does not remove the reusable app-bar pattern.

Preserve semantic tab roles, keyboard arrows/Home/End, control labels, status text, and the persistent live region when adapting the examples. Reduced motion removes the animated connection route. Do not communicate selection, availability, warning, or failure through color alone.

## Integration boundary

`preview.js` is a dependency-free example renderer. Its connection, interruption/retry, settings, search, filtering, and form states are simulated. Replace them with owned application behavior at integration time. Real streamed video retains its original pixels; the design system styles the surrounding controls and empty playback area.
