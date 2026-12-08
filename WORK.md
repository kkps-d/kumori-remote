# Work

## Release artifacts

- The [artifact-only workflow](https://github.com/kkps-d/kumori-remote/actions/runs/47977627129) passes on `codex/windows-validation-artifacts` (`eeb198c`), including the constrained-baseline fix and matching `0.1.0-alpha.2` packages. Defer publishing until the [release acceptance checks](docs/releases.md#acceptance-checks) pass.
- The packaged Linux agent and viewer (`0.1.0-alpha.1`) streamed over loopback on Ubuntu 26.04.1 GNOME Wayland with RTX 5080/NVENC and Chrome 158. Investigate the initial capture timeout and repeated GStreamer RTCP timing diagnostics. Long-run stability remains unverified.
- Windows `0.1.0-alpha.2` runtime-only startup and actual D3D12 video pass in Chrome 158 and the in-app browser at native 1600×900/60. The constrained-baseline fix excludes incompatible AMF/AMD Media Foundation output and resolves the previous one-frame stall. Live settings, reconnect/reload, keyboard/mouse/cursor, pointer-lock acquisition/release, and receiver-rendered audio across output switches are observed. Physical speaker audibility, physical touch, and disconnect during held input remain manual checks. Keep broader baseline-codec negotiation and the inactive-video-answer check deferred; local native build checks and endurance remain outside scope.
- Investigate Microsoft CPU (`mfh264device1enc`) live-switch playback on Windows/GStreamer 1.28.9: both browsers show washed-out/ghosted video and about 26–29 decoded FPS at native 60 FPS while agent statistics count about 60 encoded FPS. Drops and freezes accumulate; switching back to D3D12 restores clean 59–60 FPS. Full Windows acceptance remains incomplete.
- Radeon D3D12 live encoding averages about 4.2 ms/frame at native 60 FPS with driver 32.0.21030.2001; clean sessions show zero browser drops/freezes. Earlier standalone light-motion runs measured AMF p95 at 18.29–32.57 ms and D3D12 at 4.08–6.40 ms. AMF's live latency remains unverified while its output is incompatible with the selected browser profile.
- Validate Linux runtime-only installs and Safari/WebKit streaming and controls.

## Shared web interfaces

- Retain both landing variants (`/` and `/gaming/`) until a direction is selected. Keep them local until deployment is requested.

## Repository consolidation

- Continue migrating `containerz` and `game-stream-service` along the [deployment boundaries](docs/configurations/SUMMARY.md). Preserve `GAME_STREAM_*` variables and `containerz-*` socket/audio names until their launchers migrate.
- Write the deployment guide for [configuration A](docs/configurations/A/README.md) under `docs/configurations/A/`.
- When front-desk work resumes, build its viewer on `@kumori/web-stream-client` with `@kumori/ui` and Cirrus. Adopt the agent's [WebSocket session-end events and retained status](streamer-agent/docs/game-signaling.md). Changes to the existing receiver and browser adapter remain deferred.
- Complete [configuration C’s prototype](docs/configurations/C/Design.md#deferred-prototype) before adopting Swarm networking.
- Keep the [lightweight remote desktop configuration](docs/configurations/SUMMARY.md#planned-lightweight-remote-desktop-streaming) unlettered while its design is pending.
