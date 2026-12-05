# @kumori/web-stream-ui

Full React remote-desktop viewer using `@kumori/web-stream-client`. Includes direct and legacy game-service connections, stream settings, absolute/relative/gaming mouse modes, touch modes, keyboard shortcuts, audio, fullscreen, basic/advanced statistics, frame pacing, recent devices, and saved preferences.

## Setup

From the parent workspace, run `npm --prefix ../web ci` to install the shared source package's dependencies, then `npm ci` and `npm run dev`. `npm run build` there builds the headless library and this app into `ui/dist/`. No agent is bundled; connect to an existing compatible agent.

Launch manually at `/`, automatically with `?agentPort=<port>` or `?localAgent=127.0.0.1:<port>`, or through the legacy game service with `?instance=<UUID>`. See [integration](docs/integration.md).

## Known limits

Only the full viewer is migrated. The compact `/play/` UI and future front-desk UI are excluded. Browser security policies can restrict HTTP signaling from HTTPS pages, audio autoplay, keyboard capture, fullscreen, and Pointer Lock.

## Interface

The connection page contains the address form, large recent-device previews, and an icon-only theme toggle. Each preview and description form one connection button, with forgetting kept separate. The viewer uses compact shared controls and gives video all space below its toolbar. A short centered chevron sits inside the open top bar. When collapsed, its handle disappears after two seconds away from the cursor and reappears near the top center or on keyboard focus. Touch devices keep a faint handle visible. Ctrl+Alt+Home reveals the controls again. Menus and settings open over the video. All controls remain available on phones, where the toolbar uses two rows. See [UI ownership and verification](docs/ui.md).

## Connect motion

The Connect button moves its arrow on hover and sends it out of the button on valid activation. The screen waits up to 180ms for that departure before connecting; reduced motion connects immediately. Repeated activation is ignored during departure, and unmounting cancels the pending action. Recent-device shortcuts connect directly. Connection progress and success animations remain deferred.
