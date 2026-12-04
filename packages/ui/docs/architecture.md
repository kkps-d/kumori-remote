# Shared UI boundaries

`aesthetics/tokens.css` remains the canonical source of color pairs, fonts, spacing, shape, and motion. `src/styles.css` imports it and supplies component rules. Future consumers import `@kumori/ui/styles.css` once; pages should use semantic CSS variables rather than define another theme.

Base UI provides button, tab, and accordion behavior. Wrappers retain its props, refs, and state-aware class names for buttons and tabs. The disclosure recipe intentionally exposes a smaller title/content/value API. Controls share 48px minimum height, 12px corners, visible focus, and reduced-motion support. The DynaPuff face belongs only to the wordmark.

Keep application data, routing, authentication, streaming, and business behavior in the consuming module. This package contains no landing copy, network requests, or streamer imports. Use native semantic HTML for content and navigation; use Base UI where interaction behavior warrants it.

Add components when a real consuming screen needs them. Define appearance and variants centrally, verify both themes and interaction states, then expose the API. Integration tests live with the landing page until more consumers exist; avoid creating a second copy of components per app.

The root web workspace owns dependencies for `landing` and this package. `web-stream-client` remains an independent workspace with its own lockfile. No migration of its current UI is included.
