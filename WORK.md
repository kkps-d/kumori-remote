# Work

## Shared web interfaces

- Use the selected Fold cloud symbol and unchanged DynaPuff wordmark for shared branding.

- Retain the general landing page at `/` and the gaming-focused variant at `/gaming/` until a direction is selected. Both use Cirrus/shared components; the streaming UI remains separate.

- Use `@kumori/ui` in `web/packages/ui` and canonical Cirrus tokens for new React interfaces. The landing page is the first consumer; front-desk and streaming UI adoption remain deferred.
- Keep the landing pages local until deployment is requested. Resource previews are illustrative, and setup requires a separately running streaming agent.

## Repository consolidation

- Follow the [configuration summary](docs/configurations/SUMMARY.md) and [C's design](docs/configurations/C/Design.md) for deployment requirements and ownership decisions. Add deployment guides under `docs/configurations/<Config Letter>/` as they are written.
- Continue consolidating `containerz` and `game-stream-service` into the modules described in README.md. The configuration A client/agent migration and protocol implementation are complete.
- Coordinate renaming `GAME_STREAM_*` variables and `containerz-*` socket/audio names when their remaining launchers migrate. Existing interfaces stay supported until then.
- Adopt the streamer's [WebSocket session-end events and retained status](streamer-agent/docs/game-signaling.md) in the future front-desk. Updating the existing game-service receiver and browser adapter is deferred.
- Build the future front-desk viewer directly on `@kumori/web-stream-client`; front-desk UI/WSS signaling and Cirrus adoption remain deferred.
- Write configuration A's deployment instructions; its [direct protocol](docs/configurations/A/README.md) is implemented.
- The user will run the agent's Windows build and native runtime checks. Native input/touch, gamescope EIS, audible audio, and AMD VA-API validation are complete.

## Web stream client follow-ups

- Review the Cirrus UI mockup in `web-stream-client/ui/mockups/cirrus-viewer.html` before migrating the viewer to shared components.
- Recheck and address the previously reported viewer accessibility findings: missing main landmark and level-one heading.
- Validate streaming and controls in Safari/WebKit.

## Configuration C networking prototype

- Complete the [deferred prototype](docs/configurations/C/Design.md#deferred-prototype) before adopting Swarm networking. Validation remains pending.

## Planned remote desktop configuration

- Keep the [lightweight remote desktop configuration](docs/configurations/SUMMARY.md#planned-lightweight-remote-desktop-streaming) unlettered while its design is pending.
