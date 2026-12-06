# Work

## Release artifacts

- Use Ubuntu 26.04 LTS x86-64 as the Linux build/runtime baseline, Windows x86-64 MSVC for the Windows agent, and `/` for the static viewer. Install GStreamer separately; keep the headless npm package private.
- Use standard-library Go for release packaging/preview helpers alongside the existing Node.js viewer build; avoid Python and third-party Go dependencies in release tooling.
- Run the new artifact-only workflow on GitHub Actions and validate its Windows build using the [release process](docs/releases.md). Local Linux/viewer packaging and workflow linting pass; hosted execution is pending. Publishing remains deferred until package acceptance checks pass.
- Validate the Windows package and runtime-only installations; the [packaged Linux/viewer smoke test](docs/release-validation-2026-12-06.md) passed on the existing Ubuntu desktop. Clean-machine testing remains deferred; Windows native checks are user-owned and Safari/WebKit remains pending.
- Investigate the initial GNOME capture startup timeout and repeated GStreamer RTCP timing diagnostics recorded during packaged live validation. Subsequent sessions streamed successfully; long-run timing/stability remain unverified.

## Shared web interfaces

- Use the selected Fold cloud symbol and unchanged DynaPuff wordmark for shared branding.

- Retain the general landing page at `/` and the gaming-focused variant at `/gaming/` until a direction is selected. Both landing pages and the streaming viewer use Cirrus/shared components.

- Use `@kumori/ui` in `web/packages/ui` and canonical Cirrus tokens for React interfaces. The landing pages and streaming viewer are consumers; front-desk adoption remains deferred.
- Keep the landing pages local until deployment is requested. Resource previews are illustrative, and setup requires a separately running streaming agent.

## Repository consolidation

- Follow the [configuration summary](docs/configurations/SUMMARY.md) and [C's design](docs/configurations/C/Design.md) for deployment requirements and ownership decisions. Add deployment guides under `docs/configurations/<Config Letter>/` as they are written.
- Continue consolidating `containerz` and `game-stream-service` into the modules described in README.md. The configuration A client/agent migration and protocol implementation are complete.
- Coordinate renaming `GAME_STREAM_*` variables and `containerz-*` socket/audio names when their remaining launchers migrate. Existing interfaces stay supported until then.
- Adopt the streamer's [WebSocket session-end events and retained status](streamer-agent/docs/game-signaling.md) in the future front-desk. Updating the existing game-service receiver and browser adapter is deferred.
- Build the future front-desk viewer directly on `@kumori/web-stream-client`; front-desk UI/WSS signaling remain deferred.
- Write configuration A's deployment instructions; its [direct protocol](docs/configurations/A/README.md) is implemented.
- The user will run the agent's Windows build and native runtime checks. Native input/touch, gamescope EIS, audible audio, and AMD VA-API validation are complete.

## Web stream client follow-ups

- Validate streaming and controls in Safari/WebKit.

## Configuration C networking prototype

- Complete the [deferred prototype](docs/configurations/C/Design.md#deferred-prototype) before adopting Swarm networking. Validation remains pending.

## Planned remote desktop configuration

- Keep the [lightweight remote desktop configuration](docs/configurations/SUMMARY.md#planned-lightweight-remote-desktop-streaming) unlettered while its design is pending.
