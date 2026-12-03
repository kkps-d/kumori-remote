# Integration

## Direct agent

Serve the viewer over HTTP for existing HTTP agents. A manually entered address defaults to port 8080. `localAgent` accepts only loopback launch addresses; `agentPort` targets the viewer's hostname. Existing browser preferences and recent-device records retain their storage keys.

Keyboard input is captured only while the stage has focus. `Ctrl+Alt+Home` returns focus to the toolbar. Native input dispatch, coordinate conversion, and pointer throttling are provided by the headless package.

## Legacy game service

Build with `npm run build -- --base /viewer/` from the workspace root. Configure the existing service to serve `ui/dist/` at `/viewer/`. Full-viewer launches remain `/viewer/?instance=<UUID>`; no `/viewer/play/` build is provided.

The UI's game adapter requests temporary TURN credentials and offers under the current account's same-origin `/api/games/instances/<id>/stream/` path. It retains relay-only ICE, the existing fresh-credential retry, ended-session detection, and telemetry opt-in. Credentials are not persisted in browser storage. No backend or deployment changes are made by this migration.

## Future consumers

Front-desk should depend directly on the headless package and supply its own connector, controls, preferences, and navigation. Its UI and WSS signaling protocol are deferred. The full UI package does not export internal hooks as a second streaming API.
