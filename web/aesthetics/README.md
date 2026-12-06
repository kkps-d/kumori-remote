# Kumori Cirrus

Use the [design guide](DESIGN.md) for shared visual decisions. React applications consume [Kumori UI](../packages/ui/README.md).

For static pages, load [tokens.css](tokens.css) before [components.css](components.css) and preserve the relative path from the stylesheets to `fonts/`. Restore a saved dark theme by setting `data-theme="dark"` on the document root before paint.

Open the [interactive reference](index.html) or the [light/dark screenshot gallery](exports/index.html) to compare themes. The reference simulates resources and sessions.

The [Fold brand assets](brand/README.md) include the approved symbol and favicon.
