# Front-desk UI

Build, serve and verify this application using the [front-desk guide](../README.md#browser-ui).
It uses [Kumori UI](../../web/packages/ui/README.md) and the canonical
[Cirrus design system](../../web/aesthetics/DESIGN.md). Local React/Vite dependencies
are pinned in the front-desk npm workspace; the shared workspace supplies licensed
fonts and interactive components.

The player application never mounts operator data hooks. Session/CSRF credentials
stay in memory; the browser carries its HttpOnly cookie. Only pending workload
request bodies/idempotency keys use tab storage, scoped to the signed-in account.
Observation polling never retries mutations. Artwork and failed actions retain
explicit fallback/recovery behavior without assuming that games stopped.

Shared controls remain in `@kumori/ui`; front-desk workflow logic belongs here.
Browser playback uses the shared `@kumori/web-stream-ui` viewer. Front desk owns authenticated connection creation and workload lifecycle; see the [viewer integration contract](../../web-stream-client/ui/docs/integration.md#shared-react-viewer).

Embedded playback uses simple mode for users and the full controls for administrators. Mouse input uses gaming mode when available
and falls back to relative mode; touch uses relative trackpad gestures, with input sent
at 125 Hz. Stream quality offers Low (480p), Medium (720p), and High (1080p), preserving
the source aspect ratio and disabling presets above the stream’s limits. In simple mode, the viewer
starts at the highest supported preset, remembers quality changes, and selects the
agent’s highest-priority available encoder. If no preset fits, it retains the native
stream resolution. Set `EmbeddedViewer`’s `mode` prop to `"full"` to expose the
full input and stream settings controls.
