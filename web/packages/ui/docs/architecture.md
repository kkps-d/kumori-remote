# Shared UI boundaries

`aesthetics/tokens.css` remains the canonical source of color pairs, fonts, spacing, shape, and motion. `src/styles.css` imports it and supplies component rules. Future consumers import `@kumori/ui/styles.css` once; pages should use semantic CSS variables rather than define another theme.

Global resets live in the CSS `base` layer so consumer layout utilities can set spacing and focus treatment. Component appearance remains in shared component rules, including `controls.css`; applications should use the supplied variants rather than override colors or typography.

Menus, selects, and popovers use a shared public positioning prop type and Base UI collision handling. Bottom/start is the default; alignment flips to the opposite edge before shifting into view, and end requests reverse the preference. Positioner arguments are routed to the positioner rather than leaked onto popup DOM elements. Visible input-border edges distinguish floating surfaces from similarly colored parent panels.

Compact papers use the 12px panel radius. Menu/select item radii derive from that radius minus the paper's 4px padding and 1px border, so nested highlight curves remain concentric. Compact controls retain their independent 8px radius.

Base UI provides button, input, select, menu, popover, tooltip, dialog, tab, and accordion behavior. Wrappers retain its props, refs, and state-aware class names. The disclosure recipe intentionally exposes a smaller title/content/value API. Standard form/action controls use 48px minimum height and 12px corners; standard menu choices use 44px minimum height. Opt-in compact variants use 32px controls/options and 8px corners, with 44px targets when a coarse pointer is present. Both sizes retain focus and reduced-motion behavior. Menu group labels are uppercase and heavier than options. The DynaPuff face belongs only to the wordmark.

Keep application data, routing, authentication, streaming, and business behavior in the consuming module. This package contains no landing copy, network requests, or streamer imports. Use native semantic HTML for content and navigation; use Base UI where interaction behavior warrants it.

Add components when a real consuming screen needs them. Define appearance and variants centrally, verify both themes and interaction states, then expose the API. Integration tests live with each consuming application; avoid creating a second copy of components per app.

The `web/` workspace owns dependencies for `landing` and this package. `web-stream-client` remains an independent workspace with its own lockfile and consumes this package through a local file dependency. Both workspaces must be installed. Its Vite configuration deduplicates shared runtime dependencies so linked source uses the consuming React instance.
