# @kumori/web-stream-client

Headless browser streaming library. It receives video/audio over WebRTC and sends keyboard, mouse, touch, and gamepad input. It includes connection state, live settings and capability types, playback fallback, statistics, frame timing, and gaming mouse state.

## Setup

From the parent workspace, run `npm ci` and `npm run build -w @kumori/web-stream-client`. Import from `@kumori/web-stream-client`; the package exports compiled ESM and declarations. It is currently private and has no runtime dependencies.

See [usage and lifecycle](docs/usage.md) and [touch controller integration](docs/controller.md). Run this package's tests through `npm test` at the workspace root so its output is built first.

## Known limits

Execution needs a browser with the relevant WebRTC and DOM APIs, although importing the package does not. Pointer Lock, fullscreen, and audio depend on browser permissions and user activation. The library does not render controls, persist preferences, navigate, or implement front-desk authentication/WSS signaling.
