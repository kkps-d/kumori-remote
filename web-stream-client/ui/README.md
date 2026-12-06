# @kumori/web-stream-ui

Full React remote-desktop viewer using `@kumori/web-stream-client`. Includes direct and legacy game-service connections, stream settings, absolute/relative/gaming mouse modes, touch modes, keyboard shortcuts, audio, fullscreen, basic/advanced statistics, frame pacing, recent devices, and saved preferences.

## Setup

From the parent workspace, run `npm --prefix ../web ci` to install the shared source package's dependencies, then `npm ci` and `npm run dev`. `npm run build` there builds the headless library and this app into `ui/dist/`. No agent is bundled; connect to an existing compatible agent.

Launch manually at `/`, automatically with `?agentPort=<port>` or `?localAgent=127.0.0.1:<port>`, or through the legacy game service with `?instance=<UUID>`. See [integration](docs/integration.md).

## Known limits

Only the full viewer is migrated. The compact `/play/` UI and future front-desk UI are excluded. Browser security policies can restrict HTTP signaling from HTTPS pages, audio autoplay, keyboard capture, fullscreen, and Pointer Lock.

## Recover hidden controls

Press `Ctrl+Alt+Home` to reveal the toolbar and return keyboard focus to it.
