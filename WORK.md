# Work

## Linux GPU video

- NVIDIA implementation and acceptance are complete for gamescope and GNOME: all synthetic/game pairs, transfer verification, continuity/fallback checks and ten-minute GPU streams pass. See [results, limitations and commands](streamer-agent/docs/gpu-video-results.md); raw data remains under ignored `.local/gpu-video/`. Benchmark processes and temporary idle inhibition are stopped, and the desktop mode is restored.
- Run the [AMD hardware testing guide](streamer-agent/docs/amd-testing.md) on the user's other machine. The VA-API path is implemented; its hardware acceptance remains pending. Windows package results and remaining acceptance checks are tracked under release artifacts below.
- Retain the documented legacy-producer limitation: some linear-only gamescope builds destroy their PipeWire node on GPU negotiation failure. Use the updated runtime or force `cpu` before starting those builds. The pre-existing gamescope shutdown crash remains tracked under repository consolidation.

## Streaming latency

- Keep latency work diagnostic until implementation changes are requested. The [Gamescope investigation](streamer-agent/docs/gamescope-latency.md) identifies virtual-vblank capture scheduling and FIFO selection as the main measured source-side waits.
- Keep Gamescope source and patches unchanged for this latency work. Limit follow-up options to supported runtime/game settings and Kumori-owned code; implementation remains deferred until requested. The faster mailbox workload is an isolation experiment, not an accepted fix or a demonstrated saving for every game. Client-side delays are outside the current investigation.
- If investigation resumes, independently cap the game and encoded stream at 60 fps while comparing Gamescope at 60/120 Hz. Its latency benefit and CPU/GPU/power cost remain unmeasured; do not adopt a blanket 120 Hz default from the existing results.

## Release artifacts

- Build fresh matching Linux, Windows and viewer artifacts from merged `main`; the [passing Windows-validation workflow](https://github.com/kkps-d/kumori-remote/actions/runs/47977627129) at `eeb198c` predates the Linux GPU changes. Defer publishing until the [release acceptance checks](docs/releases.md#acceptance-checks) pass.
- The packaged Linux agent and viewer (`0.1.0-alpha.1`) streamed over loopback on Ubuntu 26.04.1 GNOME Wayland with RTX 5080/NVENC and Chrome 158. Investigate the initial capture timeout and repeated GStreamer RTCP timing diagnostics. Long-run stability remains unverified.
- Windows `0.1.0-alpha.2` runtime-only startup and D3D12 streaming passed in Chrome 158 and the in-app browser on Radeon driver 32.0.21030.2001. Physical speaker audibility, physical touch, disconnect during held input and endurance remain unverified. Keep broader baseline-codec negotiation and the inactive-video-answer check deferred.
- Investigate the [Microsoft CPU live-switch playback failure](streamer-agent/docs/known-issues.md#encoders). Full Windows acceptance remains incomplete. AMF live latency remains unverified while its output is incompatible with the selected browser profile.
- Validate Linux runtime-only installs and Safari/WebKit streaming and controls.

## Shared web interfaces

- Retain both landing variants (`/` and `/gaming/`) until a direction is selected. Keep them local until deployment is requested.

## Repository consolidation

- Validate Warcraft III save/load and sequential sessions on two NFS launch nodes using its separate writable player mount.
- Validate vanilla Minecraft world save/load and sequential sessions on two NFS launch nodes using its new read-only installation and writable player mount. Modded installations are out of scope.
- Investigate gamescope's shutdown segmentation fault after Minecraft exits normally; the streamer retains the game's successful exit status.
- Continue migrating `containerz` and `game-stream-service` along the [deployment boundaries](docs/configurations/SUMMARY.md). Preserve `GAME_STREAM_*` variables and `containerz-*` socket/audio names until their launchers migrate.
- Complete the [container repository storage acceptance](container-repository/README.md#node-storage-and-acceptance): validate actual save/load behavior and sequential sessions on two native Linux nodes before accepting the managed game-storage model. Single-host NFS prefix initialization, intro streaming and settings persistence passed.
- Write the deployment guide for [configuration A](docs/configurations/A/README.md) under `docs/configurations/A/`.
- When front-desk work resumes, build its viewer on `@kumori/web-stream-client` with `@kumori/ui` and Cirrus. Adopt the agent's [WebSocket session-end events and retained status](streamer-agent/docs/game-signaling.md). Changes to the existing receiver and browser adapter remain deferred.
- Complete [configuration C’s prototype](docs/configurations/C/Design.md#deferred-prototype) before adopting Swarm networking.
- Keep the [lightweight remote desktop configuration](docs/configurations/SUMMARY.md#planned-lightweight-remote-desktop-streaming) unlettered while its design is pending.
