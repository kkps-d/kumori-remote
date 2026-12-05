# @kumori/web-stream-client

Headless browser streaming library. It receives video/audio over WebRTC and sends keyboard, mouse, and touch input. It includes connection state, live settings and capability types, playback fallback, statistics, frame timing, and gaming mouse state.

## Setup

From the parent workspace, run `npm ci` and `npm run build -w @kumori/web-stream-client`. Import from `@kumori/web-stream-client`; the package exports compiled ESM and declarations. It is currently private and has no runtime dependencies.

## API

- `createStreamClient({ openConnection? })`: `connect`, `disconnect`, `dispose`, `getSnapshot`, and `subscribe`. The default connector is `connectToStreamerAgent`.
- `getStreamerAgentCapabilities(address, signal?)`: read cached device support, including unknown values.
- `connectToStreamerAgent(address, signal)`: capability preflight, WebRTC setup, session lookup, and SSE observation.
- `connectHttpSession(offerUrl, signal, configuration?, options?)`: shared offer/settings transport, also used by the game adapter. Direct lifecycle observation is enabled through `options.capabilities`.
- Direct connections expose `subscribeSessionEnded(listener)` and `checkSessionStatus()`. Terminal notifications replay to late listeners; ended states carry a reason.
- `attachStreamPlayback(video, stream, options?)`: media binding, mute control, audio-blocked state, and `dispose`.
- `attachRemoteInput(options)`: native input binding, `sender` for shortcuts/rate updates, and `dispose`.
- `observeStreamStats`, `observeEncodingStats`, and `observeFramePacing`: explicit observation functions returning stop callbacks.
- `StreamerAgentConnection` and `StreamerAgentCapabilities`, plus settings, input,
  statistics, and frame interval types and pure helpers are exported from the same entry point.

See [usage and lifecycle](docs/usage.md). Run this package's tests through `npm test` at the workspace root so its output is built first.

## Known limits

Execution needs a browser with the relevant WebRTC and DOM APIs, although importing the package does not. Pointer Lock, fullscreen, and audio depend on browser permissions and user activation. The library does not render controls, persist preferences, navigate, or implement front-desk authentication/WSS signaling.
