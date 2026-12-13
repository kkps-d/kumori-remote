# Work

## Configuration B

- Implement the [single-node lifecycle contract](docs/configurations/B/README.md). Keep workload identity/state separate from viewer sessions and connectivity; standalone `node-agent` owns local player volumes and enforces one active workload per user/software across versions. Preserve existing streamer registration and catalog interfaces while migrating the predecessor services.
- The [standalone node-agent](node-agent/README.md) now provides local CLI/TUI launch/stop, stable player volumes, read-only software mounts, restart reconciliation and current health/resource reports. Continue from the control-plane milestone below; carry the existing daemon client/lifecycle boundaries into management WSS rather than adding a separate launcher.
- Defer resource management for a separate detailed review: automatic capacity admission, reservations, CPU/RAM limits, swap policy, GPU allocation/sharing and storage quotas. Initial measurements are informational and operators avoid overcommitting the host. Keep launch prerequisite checks and one active workload per user/software to protect player data.
- **Control-plane milestone:** define the versioned node WSS messages and persistence around the lifecycle contract: enrollment/authentication, command acknowledgements and deduplication, connection fencing, ordered full snapshots, pending offline Stop and stale-state presentation. Add Go `front-desk` authentication/authorization, catalog access and durable workload intent; port useful predecessor behavior without carrying over its hard-coded game catalog or old wire protocol wholesale.
- **Streaming milestone:** integrate the separate per-workload agent WSS connection, scoped registration credentials and temporary TURN credentials. Implement authenticated streamer reconnect and connection replacement, and adopt session-end events/retained status in the front-desk receiver and browser adapter. Build the embedded viewer on `@kumori/web-stream-client`, `@kumori/ui` and Cirrus; enforce relay-only transport on browser and agent.
- **B acceptance:** verify sign-in → launch → play → stop → relaunch with saved settings through the public front desk and TURN. Cover two-user authorization/storage isolation, version exclusion, prerequisite rejection, viewer replacement and service/network failure recovery against the contract. Keep resource management, optional telemetry collection, lobby networking and managed configuration C outside this milestone.
- When adding front-desk accounts, define an explicit mapping from the node's local user profiles to authenticated identities while preserving existing player-volume ownership. Local profile display names and archive state are persisted; neither renaming a label nor restoring an ID moves saves.
- Resolve remaining control-plane settings before shipping: account provisioning/session policy and node enrollment; front-desk storage and node wire schema; heartbeat deadlines; signaling credential lifetime/rotation; retry and terminal/deduplication record retention. The local node uses durable JSON with no automatic record pruning, bounded command validity, and documented startup/shutdown/sampling defaults. Define pruning before introducing expiry; retention must cover delivery retries. Local player volumes remain stable across software versions; version changes need an explicit compatibility warning, with automatic migration deferred.

## Linux GPU video

- Validate the remaining AMD coverage: GNOME desktop capture, 4K/120 fps cases and real-game workloads, including the user's other machine. Use the [AMD hardware testing guide](streamer-agent/docs/amd-testing.md).

## Streaming latency

- Keep latency work diagnostic until implementation changes are requested. The [Gamescope investigation](streamer-agent/docs/gamescope-latency.md) identifies virtual-vblank capture scheduling and FIFO selection as the main measured source-side waits.
- Keep Gamescope source and patches unchanged for this latency work. Limit follow-up options to supported runtime/game settings and Kumori-owned code; implementation remains deferred until requested. The faster mailbox workload is an isolation experiment, not an accepted fix or a demonstrated saving for every game. Client-side delays are outside the current investigation.
- If investigation resumes, independently cap the game and encoded stream at 60 fps while comparing Gamescope at 60/120 Hz. Its latency benefit and CPU/GPU/power cost remain unmeasured; do not adopt a blanket 120 Hz default from the existing results.

## Release artifacts

- Defer publishing until the [release acceptance checks](docs/releases.md#acceptance-checks) pass. Fresh matching Linux, Windows and viewer artifacts (`0.1.0-dev.eb0ec84`) are available from the [validated merged-main workflow](https://github.com/kkps-d/kumori-remote/actions/runs/49080690088) at `eb0ec84`.
- The packaged Linux agent and viewer (`0.1.0-alpha.1`) streamed over loopback on Ubuntu 26.04.1 GNOME Wayland with RTX 5080/NVENC and Chrome 158. Investigate the initial capture timeout and repeated GStreamer RTCP timing diagnostics.
- Windows `0.1.0-alpha.2` runtime-only startup and D3D12 streaming passed in Chrome 158 and the in-app browser on Radeon driver 32.0.21030.2001. Physical speaker audibility, physical touch and disconnect during held input remain unverified. Keep broader baseline-codec negotiation and the inactive-video-answer check deferred.
- Investigate the [Microsoft CPU live-switch playback failure](streamer-agent/docs/known-issues.md#encoders). Full Windows acceptance remains incomplete. AMF live latency remains unverified while its output is incompatible with the selected browser profile.
- Validate Linux runtime-only installs and Safari/WebKit streaming and controls.
- Long-session/endurance testing is intentionally skipped; long-run stability remains unverified.

## Shared web interfaces

- Retain both landing variants (`/` and `/gaming/`) until a direction is selected. Keep them local until deployment is requested.

## Repository consolidation

- Investigate gamescope's shutdown segmentation fault after Minecraft and OpenArena exit normally; the streamer retains the game's successful exit status.
- Continue migrating launch coordination and game-service components from `containerz` and `game-stream-service` along the [deployment boundaries](docs/configurations/SUMMARY.md). Preserve `GAME_STREAM_*` variables and `containerz-*` socket/audio names until their launchers migrate.
- Complete the [container repository storage acceptance](container-repository/README.md#node-storage-and-acceptance): validate remaining NFS-backed save/load behavior and sequential sessions on two native Linux launch nodes, including Warcraft III and vanilla Minecraft. Warcraft III save/load over NFS on one node and local Minecraft world save/load across container recreation passed; both migrations are recorded in [completed work](WORK-DONE.md#2026-12-09). Modded Minecraft is out of scope.
- Track front-desk receiver, browser adapter and viewer integration under [configuration B](#configuration-b).
- Complete [configuration C’s prototype](docs/configurations/C/Design.md#deferred-prototype) before adopting Swarm networking.
- Keep the [lightweight remote desktop configuration](docs/configurations/SUMMARY.md#planned-lightweight-remote-desktop-streaming) unlettered while its design is pending.
