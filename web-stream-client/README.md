# Web stream client

Two private npm packages share the browser streaming implementation:

- [`@kumori/web-stream-client`](headless/README.md): headless TypeScript library, built as ESM with declarations. No React, styles, or automatic storage.
- [`@kumori/web-stream-ui`](ui/README.md): the full React viewer, importing the headless package through its public API.

## Setup

Use Node.js 24 or newer and npm. Run commands from this directory:

```sh
npm --prefix ../web ci
npm ci
npm run dev
```

The viewer runs at `http://localhost:5173`. Enter a direct agent address, or use `?localAgent=127.0.0.1:8080`, `?agentPort=8080`, or the legacy same-origin game launch `?instance=<UUID>`.

Build and run the companion agent using [streamer-agent](../streamer-agent/README.md).

When editing the headless library, run `npm run build -w @kumori/web-stream-client -- --watch` in a second terminal.

## Build and checks

For browser tests, install Chromium with `npx playwright install chromium` or set `KUMORI_BROWSER_PATH` to an existing executable.

```sh
npm run format
npm run format:check
npm run lint
npm test
npm run test:browser
npm run build
```

The build creates `headless/dist/` and the static site in `ui/dist/`. For hosting beneath the legacy game service:

```sh
npm run build -- --base /viewer/
```

The full viewer is then served at `/viewer/`; `/play/` is intentionally excluded.

For a versioned static archive and checksum, follow [release packaging](docs/releases.md).

## Known limits

The compact standalone viewer is deferred. Front desk and the standalone application share the exported React viewer. The full viewer uses shared Kumori components and Cirrus styling. Direct connections implement [configuration A](../docs/configurations/A/README.md) and require the updated agent; game-service signaling remains supported. Browsers can require a gesture to enable audio, Pointer Lock, or fullscreen. The current agent requires H.264 in the WebRTC offer; the tested Firefox runtime needed OpenH264 enabled. An HTTPS viewer needs HTTPS signaling; direct HTTP agents should be tested from an HTTP viewer.
