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
Browser playback will depend on the headless streaming client in a later milestone,
rather than importing the standalone viewer’s private hooks.
