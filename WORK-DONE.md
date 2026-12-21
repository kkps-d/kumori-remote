# Completed work

## 2026-12-21

- Trimmed game runtime images while keeping AMD+NVIDIA drivers and core debugging tools: dropped SSH/test binaries (`piano-tester`, `input-visualizer`, `audio-test`, `libsdl3-0`, `gstreamer1.0-plugins-ugly`), stripped `streamer-agent` and docs/man/locales, added a shared 64-bit `kumori/wine-devel` base (dropping 763 MB of `i386-windows` for Witcher 3 and Cyberpunk 2077), and dropped 557 MB of `i386-windows` from 64-bit HoloCure while keeping WoW64 for 32-bit WC3. All six games passed RTX 5080 smoke tests against LAN NFS exports, were pushed to `192.168.0.18:5443` and activated in the LAN catalog, and 11.37 GB of superseded images were pruned on `kumoridockerhost`.

- Fixed and verified `b-node-create-timeout` in `node-agent`: raised container create / helper probe timeouts from 15s/30s to 60s in `linuxhost.Docker`, and updated `agent.Manager.Reconcile` to reap late-created matching stopped helpers or never-started containers owned by terminal workloads while keeping unrecognized or unexpected containers fail-closed. Verified with `go vet` and `go test -race ./...`.

- Fixed and verified `b-streamer-container-capture` in `streamer-agent` (`96f9b10`): allowed RFC 3986 Base64 userinfo characters (`+` and `=`) produced by `front-desk`'s Go `url.UserPassword` in `turn_url::validate`, added a regression test, and added `warn` logging for `InvalidOffer` rejections. Passed Rust formatting, Clippy, unit tests and an OpenArena container embedded TURN relay smoke (NVENC 1280×720, 131 decoded frames in 2.0s, 96,000 audio samples, input channel open).

- Closed out NVIDIA published-runtime and registry acceptance (`b-nvidia`) and trimmed Configuration B acceptance in `STATUS.json`: closed `b-code-review`, `b-local-turn`, `b-version-warning` and the already-verified `config_b_acceptance` items, deferred `b-retention` to post-B scaling, split out the two NVIDIA follow-up code bugs (`b-streamer-container-capture`, `b-node-create-timeout`), and consolidated remaining public verification into one external-browser smoke (`b-external`).

- Refreshed the persistent local NVIDIA testing stack with current UI/node binaries, digest-pinned local images and TURN while preserving accounts, player identities and saves. Both logins, all six catalog entries and OpenArena embedded 720p video/received audio passed. The current-source streamer reproduced its offer failure; the local testing images use the previously validated published streamer. Stopped the smoke sessions and retained private backup/configuration/evidence.

- Copied and verified all 1,808 Witcher files locally and through same-host read-only NFS. Actual Front Desk cold launch, authenticated embedded relay video/audio/input, new quicksave/Master Volume 83 reload, cache logs, outage Stop/recovery and player isolation passed on the published runtime. Recorded disk-backed create/late-helper, current-source capture and initial New Game limits; complete acceptance remains partial. Preserved profiles and retained the verified installation for follow-up. See [same-host evidence](docs/nvidia-witcher-samehost.md).

- Completed the approved native NVIDIA follow-up: isolated cold pulls, actual registry roles, scoped outage/cancellation/restart/timeout/disk recovery, changed-digest launch, same-host OpenArena and coherent standalone previous-release rollback with actual saved-game reload. Preserved eight complete profiles and removed all three test engines, stores, bridges and exports; restored `nfsd` to unloaded. Strict Witcher same-host is blocked by installation storage. See [follow-up evidence](docs/nvidia-registry-followup.md).

- Validated all six published games on RTX 5080/NVENC for gameplay, received audio, save/settings reload and second-player isolation. Current-streamer loss recovery, held-input release, native capture/portal shutdown and runtime-only archive startup passed. Preserved synthetic saves and removed acceptance resources. Isolated registry/layout, two-node and public gates remain open; see [NVIDIA evidence](docs/nvidia-validation.md).
- Fixed the fullscreen browser test to await React hint removal; all 19 front-desk browser checks pass. Go/Rust/client suites and all six opt-in Linux plugin/device tests also pass.

## 2026-12-20

- Released front-desk locks around authority replies and streamer handshakes, reduced observation/publication overhead, fixed indexed SQLite upserts and replacement-connection pragmas, validated raster artwork with configured TLS transport, and added save-compatibility warnings and recovery guidance. Public access checks were read-only; HTTPS/TURN were stopped. Broader storage/retention work is proposed separately.

- Hardened enrollment/configuration, viewer lifecycle/retries, protocol credentials and node recovery. Runtime mutations no longer block inventory; streamer setup observes cancellation and video repair negotiates NACK/RTX. Local acceptance and release latency evidence are recorded in [the acceptance report](docs/local-streaming-acceptance.md); production services were untouched.

- Added explicit proxy-aware login throttling and unprivileged service configuration, rejected invalid snapshots without acknowledgement, preserved durable intent decisions and separated stream freshness from catalog availability. Added local HTTP/WSS and proxy regressions; service-account creation and deployment remain unapplied.

- Preserved healthy viewers across brief storage-read failures, retained admission during resync, persisted bounded Stop backoff and removed redundant current-connection lookups. Stabilized accessibility scans after entrance animations; Preparing/retry browser flows pass. Production services were untouched.

- Fixed Configuration B ownership-conflict signaling, registered-container direct HTTP exposure, streaming deadlines, credential-dialog recovery and stale-login expiry. Focused local acceptance passed; production services were untouched. Broad browser regressions remain tracked in STATUS.json.

- Reconciled Configuration B’s historical code review against `32fb291`, closed superseded UI findings and tracked remaining source findings separately from runtime acceptance. Updated the AMD game matrix while preserving the HoloCure exception and separate public/NVIDIA gates.

- Completed AMD validation for all five remaining production games; the user accepted HoloCure’s raw-save-hash exception because its upgrade/settings reload and isolation pass. Cyberpunk’s black loading transition cleared into gameplay; no crash reproduced. Verified cached relaunches and removed all temporary resources. See [AMD evidence](docs/amd-five-validation.md).

## 2026-12-19

- Migrated the front-desk UI to Tailwind CSS v4 with Cirrus tokens, preserved existing player/viewer changes, and corrected Preflight/cascade differences through desktop/mobile visual comparisons in both themes.

- Corrected detail-page freshness alignment, added an accessible game-search focus button, stabilized the home/detail cover crop frame, and fixed mobile header wrapping after reviewing desktop/mobile screenshots.

- Polished front-desk player pages with shared 36px rounded header controls and centered 1200px foreground tracks over full-width hero/detail backgrounds, with responsive gutters. Admin and stream layouts retain their existing boundaries.

## 2026-12-18

- Implemented Thread 2 authenticated streaming signaling: bounded front-desk request forwarding, login/workload/generation-bound viewers, owner-safe status/ICE/WHEP/SSE routes, prompt revocation and offline Stop cleanup, private coturn REST credentials, and Rust reconnect with generation-scoped late-setup cleanup. Management staleness and viewer observer loss preserve healthy media. Shared contracts and operator configuration are documented. Embedded viewer and public TURN acceptance remain pending; no deployment or game cutover occurred.

- Implemented durable streamer registration: private node state v4 credentials and Docker environment-file delivery, independent fenced hash publication, front-desk schema v4 digest grants/revocation tombstones, and authenticated replacement-safe streamer sockets. Existing identities/history and containers are preserved; relaunch adopts credentials. Signaling forwarding, reconnect/TURN, embedded playback and real public acceptance remain pending.

- Fixed early streaming attachment during source initialization: no-frame probes remain unresolved, while absent encoders and explicit pipeline errors stay distinct. Retryable offers create no session; the viewer reuses its offer with cancellation and a bounded retry budget. Live AMD Witcher attachment recovered through five automatic retries into VA-API playback without a reconnect, and normal attachment passed. Rust/client regression suites, Clippy, release/viewer builds and formatting passed. Windows cross-check remains blocked by the missing MinGW C compiler; Windows runtime behavior was not tested.

- Verified fresh AMD Witcher 3 gameplay through the local 1080p60 VA-API viewer: loaded Kaer Morhen, moved the character, created separate manual/quick saves, stopped and recreated the container, loaded the new gameplay save and verified Master Volume 92 in the settings UI. Save/settings hashes matched across recreation; the original checkpoint and companion files remained unchanged. Reproduced no-frame encoder probes on three launches and the early-viewer error on a controlled trial; later reconnect recovered hardware playback without runtime changes. Broader AMD and public streaming acceptance remain separate.

- Added the [new-node setup checklist](node-agent/docs/new-node.md) for existing repository credentials/NFS, local runtime images, authority enrollment and LAN HTTPS access. Prepared the fresh AMD node's Witcher 3 runtime and verified front-desk launch, read-only game storage, Vulkan, local 1080p menu playback and keyboard input; subsequent gameplay/save-load acceptance is recorded above. Machine-specific configuration and credentials stay outside tracked files.

## 2026-12-17

- Documented the optional plexus administration APIs and `plexus-admin.v1` authority extension, including front-desk forwarding, worker credential ownership, durable mutation recovery and explicit placement. Kept bindings excluded and implementation deferred.

## 2026-12-14

- Added opt-in same-host local-viewer URLs for running owned games while embedded playback is deferred. Validated loopback endpoints, ownership and stale/Stop gating; production player responses remain unchanged.

- Added the Cirrus front-desk management UI for players and administrators, same-origin serving and authenticated authority-delivered covers with durable deduplicated storage. Verified browser authorization/retry/admin flows and NVIDIA OpenArena launch/stop, input/playback through the local viewer, display defaults/overrides and preserved settings. Embedded public streaming remains deferred.

- Connected node-agent outbound to the front desk with fenced WSS, coherent catalog/health snapshots, bounded updates, durable remote Play/Stop and reconnect recovery. NVIDIA OpenArena verified authenticated launch/input/playback, display overrides/defaults, preserved settings/player volumes, uninterrupted gameplay across both service restarts and pending offline Stop. Local CLI/TUI reports connection state independently of game lifetime.

- Simplified the front desk to one enrolled execution authority (standalone node or plexus), one report/catalog and account-level player identities. Removed worker registries, per-node bindings and host selection. Added atomic legacy-state migration and standalone/plexus enrollment, ownership and recovery tests.

- Removed the per-node catalog read endpoint and catalog-entry copies in node administration responses. Preserved internal snapshot reporting, game-library access and operator readiness metadata.

- Replaced player-facing node APIs with a game catalog, game Play and explicit workload projections. Host/player bindings and management details remain internal or admin-only; verified hidden identities, ownership, aliases, stable save routing and existing recovery behavior.

- Added the single-instance Go front-desk backend with SQLite persistence, local accounts, admin/player APIs, node enrollment and bindings, authenticated management WSS, coherent observations and durable Play/Stop recovery. Verified the control path against persistent simulated nodes; real node connectivity, streaming and UI remain separate milestones.

- Recorded node-plexus reuse and front-desk product-policy boundaries in the management protocol. Kept streaming entitlements deferred and noted requested container replacement as the tentative runtime display-change approach.

- Implemented shared node management v1 types, strict codecs and fixtures, plus node state v3 with stable identity, durable positive/negative outcomes, fenced FIFO admission and lookup barriers. Existing state upgrades preserve workloads, player identities and saves; catalog revision/version checks freeze the same validated launch input. Front-desk/WSS integration remains open.

- Simplified Warkey save feedback and added the native Inventory (F8) hint through generated player-local UI strings. Preserved saved bindings, custom UI files and the read-only shared installation; updated the hosted and local WC3 images.

- Defined [node management protocol v1](docs/configurations/B/node-protocol.md) for authenticated outbound control, catalog/health reporting, durable command outcomes and reconnect recovery. Recorded the staged front-desk/node implementation plan and remaining account/store decisions in [WORK.md](WORK.md#configuration-b).

- Redesigned node-agent's TUI with adaptive terminal colors, resource meters, clearer forms and contextual help, and responsive list/detail views. Accepted launches open Workloads and select the returned workload; selection stays visible through resize and tab changes. Retained monochrome operation and existing daemon behavior.

## 2026-12-13

- Added per-launch game display width/height/FPS overrides to node-agent's API, CLI and TUI. Omitted fields use catalog defaults; resolved settings persist with the workload while the catalog and existing workloads remain unchanged.

- Added Warkey inventory hotkeys to the hosted and local Warcraft III runtime, with F8 settings and persistent player bindings. Fixed inherited bitmap-font state across container recreation. Replaced the active image while retaining rollback copies and preserving the shared installation, saves, artwork and catalog version.

- Added persistent local user profiles, a Catalog user picker and a Users management tab to node-agent. Existing workload owners migrate without changing saves; operators can create profiles, edit display names and archive/restore inactive IDs through the TUI or CLI.

- Implemented the [standalone Go node-agent](node-agent/README.md) with private CLI/TUI control, catalog-driven workloads, persistent local player volumes, restart recovery and current host monitoring. Verified OpenArena on NVIDIA and AMD through the existing viewer, saved settings across container recreation, concurrent-user storage isolation, rejected software writes and uninterrupted NVIDIA playback across daemon restart. Added race-enabled lifecycle/platform/socket/TUI tests and CI; front-desk integration and resource management remain open.

- Defined [configuration B's lifecycle contract](docs/configurations/B/README.md), including workload/session identity, standalone storage, launch/stop states, retry and recovery behavior. Recorded the node-agent-first implementation sequence and remaining configuration decisions in [WORK.md](WORK.md#configuration-b).

- Fixed browser-test screenshot paths on Windows by converting file URLs with `fileURLToPath`.
- Added human-readable [configuration A deployment guides](docs/configurations/A/README.md) for Linux and Windows hosts, viewer hosting, network access, first connection and troubleshooting. Kept the shared direct-streaming contract in a separate protocol reference.
- Rebuilt the display and streamer runtimes with Gamescope `containerz6` and completed AMD Gamescope smoke validation: DMA-BUF/VA GPU video, live 1080p60 ↔ 720p30 changes, automatic CPU preprocessing recovery at startup and during playback, and forced-GPU failure behavior. Recovery retained VA hardware encoding and the active WebRTC session during playback. Successful streams had no receiver drops or packet loss. Agent/viewer regression checks and live NVIDIA desktop streaming also passed. Remaining AMD coverage is tracked in [WORK.md](WORK.md#linux-gpu-video).
- Migrated and activated OpenArena 0.8.8 with a runtime-only image, separate read-only installation and writable player data. Verified all 50 installation files over LAN NFS, NVIDIA video/audio streaming, browser input, settings persistence and saved-demo playback across container recreation. Retained the six games' alternate artwork and source credits; filled every missing live catalog cover/alternate image while preserving HoloCure's existing images and all prior active versions. Cover files stay outside Git. AMD, cross-node storage and lobby acceptance remain separate.
- Merged Windows validation into `main`, preserving the Linux GPU video pipeline and applying the shared constrained-baseline requirement to its native encoder probes. Built matching Linux, Windows and viewer artifacts (`0.1.0-dev.eb0ec84`) in the [passing artifact workflow](https://github.com/kkps-d/kumori-remote/actions/runs/49080690088).
- Documented the [Gamescope latency investigation](streamer-agent/docs/gamescope-latency.md), including measured capture/FIFO waits, workload limits, and the decision to avoid Gamescope source changes. Production code and existing runtime images remain unchanged. The independently capped 60 fps game/stream comparison remains open.

## 2026-12-12

- Implemented Linux DMA-BUF GPU preprocessing with NVIDIA GL/NVENC, matched VA-API, automatic CPU retry and troubleshooting overrides. Completed all 60 NVIDIA synthetic/game samples and ten-minute streams for both capture modes, with zero receiver drops. Verified actual GPU memory/transfers, colors/static keepalive, live settings, delivered input, decoded audio, reconnects and injected-error recovery. [Measured results](streamer-agent/docs/gpu-video-results.md) include paired changes, variability, timing limits and commands; the [AMD handoff](streamer-agent/docs/amd-testing.md) remains ready for hardware testing. Rust/runtime/Python checks, Clippy, release, Windows-target checking and affected image builds pass. Preserved raw data under `.local/`, restored the desktop and stopped benchmark processes; the existing compositor shutdown crash remains documented.

## 2026-12-09

- Added and published Warcraft III 1.26.0.6401 with shared read-only assets and separate player data. Verified NVIDIA gameplay, in-game save/load across container recreation, all 924 file checksums over LAN NFS and rejected software writes; activated the exact tested runtime and preserved existing installations and player profiles.

- Published and activated Minecraft 1.21.11 on the infrastructure repository with its exact tested runtime. Verified all 4,798 file checksums, internal symlinks, Java execution and rejected writes over LAN NFS as UID 1000.
- Added the vanilla Minecraft runtime and catalog definition with shared read-only client files, assets and Java, plus writable player data. Verified local world save/load and player identity across container recreation.
- Published and activated The Witcher 3 on the infrastructure repository with a runtime-only image and separate read-only installation. Verified all 1,808 file checksums, LAN NFS access and write rejection, and launcher initialization/restart/save-preservation checks. Preserved the original image and player profiles; full gameplay acceptance remains open.
- Published and activated Cyberpunk’s prepared installation and exact runtime on the infrastructure repository. Verified all 173 game-file checksums, LAN NFS reads as UID 1000 and rejected writes; preserved the original installation and player data. Gameplay acceptance remains separate.

## 2026-12-08

- Required browser-selected constrained-baseline H.264 in encoder probes and live streams, fixed the Windows-only unused parameter and distribution-guide packaging paths, and built matching `0.1.0-alpha.2` agent/viewer artifacts on Linux and Windows.
- Validated the Windows runtime-only packages outside the repository: D3D12 video at native 1600×900/60, keyboard/mouse/cursor input, Chrome pointer lock, live settings, reconnect/reload, and receiver audio rendering across output switches. Remaining acceptance checks and Microsoft CPU playback failures are tracked in [WORK.md](WORK.md).
- Migrated the container repository, HoloCure installation/runtime and existing credentials to the infrastructure host; verified checksums, admin/catalog/artwork access and read-only NFS from a LAN client before removing the local deployment and data volume. Expanded the destination root filesystem to use its available LVM capacity.
- Prepared the infrastructure host with Docker Engine, Compose, and Buildx; enabled startup and verified container execution and passwordless administrative access through the deployment account. Kept host access details in Git-ignored `.infra/`.
- Configured and verified key-based SSH access to the remote setup host; kept connection details and the host deployment role in Git-ignored `.infra/`, referenced by `AGENTS.md`.

## 2026-12-07

- Added optional alternate artwork, shared image uploads with WebP support, and previews for both repository artwork fields.

- Simplified repository publication to path checks and a small completion record; removed game-file checklists and hashing, preserved manual versions, and condensed the design decisions.

- Added HoloCure's runtime definition and verified installation to the development repository, using shared read-only assets and separate writable player data.
- Deployed a persistent local container repository development instance with a dedicated data volume, private credentials and LAN/local access.
- Implemented the [container repository](container-repository/README.md) with a Go/YAML catalog, manual versions, staged publication, a Cirrus admin UI and Compose/NFS deployment. Migrated and built the runtime image chain; Cyberpunk streamed its intro with NFS-backed game/player storage and retained settings across container recreation. Gameplay and two-node acceptance remain open.

## 2026-12-06

- Moved agent packaging to standard-library Go and added a local preview server for viewer archives.

## 2026-12-05

- Added versioned Linux, Windows, and viewer packaging with checksums and a manual artifact-build workflow.
- Migrated the Rust agent and implemented [configuration A](docs/configurations/A/README.md) in the agent and browser client. Adopted Kumori names while preserving existing game-service interfaces.
- Verified Linux desktop input, gamescope EIS, audible Opus playback, and AMD VA-API. Added diagnosis for NVIDIA driver/library mismatches and verified NVENC after reboot.
- Adopted shared Cirrus controls in the viewer, including a recoverable hidden toolbar and reduced-motion support.

## 2026-12-02 to 2026-12-04

- Migrated the headless browser client and full React viewer. Verified the existing game-service and TURN integration in Chrome and Firefox.
- Established the shared web workspace, Cirrus design system, Fold branding, and general and gaming landing pages.
- Defined direct, single-node, and managed deployments in the [configuration summary](docs/configurations/SUMMARY.md). Recorded the proposed Swarm networking design and its outstanding prototype.

## 2026-12-18

- Investigated [live service game support](docs/live-service-games.md) using Genshin Impact: documented Linux container constraints, shared read-only assets, operator-managed base/hotfix releases, selective writable state and maintenance/retention gaps. Archived as low-priority future work; no game was downloaded or installed, and compatibility remains unverified.

- Closed the [game runtime shutdown investigation](container-repository/images/streamer/lifecycle.md) as a one-off observation: all six games exited successfully through their menus, and Witcher also exited after loading an existing save. No runtime fix is planned; original saves were preserved.

- Completed configuration B Thread 3: explicit authenticated embedded Open stream with relay-only temporary ICE, shared playback/input/settings, retained session reasons and scoped viewer teardown. Removed temporary front-desk local viewer configuration/projection/links; standalone direct playback remains supported. Thread 4 deployment/cutover and public TURN acceptance remain deferred awaiting ignored credential transfer and user instruction.

## 2026-12-19 — public deployment

- Deployed the Go front desk and embedded UI behind the existing HTTPS/WSS proxy, preserving the active AMD stack’s service, authority, account/player identities and saves. Retained coherent state/player backups and rollback configuration; refreshed only streamer, Witcher and OpenArena runtimes.
- Real local-browser TURN acceptance passed for OpenArena/Witcher video, received audio samples, input, viewer replacement, offline Stop, service restart/reconnect recovery and separate player volumes. Saved settings survived recreation and reloaded in OpenArena; early Witcher offer readiness retries recovered automatically. Public-host TURN probes accepted valid credentials and rejected expired/invalid credentials. Live stream-settings/replacement subsequently failed with no video and PipeWire buffer warnings; full Configuration B acceptance remains open in WORK.md.

## 2026-12-19 — cadence ownership correction

- Corrected Linux rate-only updates to retain capture/encoder and apply cadence caps at a safe upstream boundary. Actual-session and held-frame regressions cover ownership and progress; direct VA-API 60/30/60 encoded cadence and ten OpenArena TURN rate/replacement cycles passed. Rapid-cancel and Witcher no-video failures remain unresolved; whole-session media ownership refactor is proposed in WORK.md.

## 2026-12-19 — streaming teardown

- Released live media independently of retained session records and fenced Stop against updates/monitors. Fixed the observed cancelled-offer deadlock by flushing WebRTC before pad deactivation and stopping transport before joining optional audio. Scoped OpenArena/Witcher TURN rate changes, viewer replacement, actual in-flight cancellations, fresh Witcher readiness and direct VA-API playback passed; broader Configuration B acceptance remains tracked in WORK.md.

## Predecessor streaming comparison — 2026-12-19

- Rebuilt the preserved predecessor agent offline and reproduced loss-associated freezes in three moving OpenArena relay samples. A shared-runtime new-agent control also froze; both omit generic NACK/RTX. This isolates shared agent behavior, not the complete historical stack. Diagnostic workloads and signaling were stopped; original data and public service were preserved. See [measurements and limits](streamer-agent/docs/gameplay-hitching.md#reconstructed-predecessor-agent-comparison).

## 2026-12-19

- Implemented centralized digest-pinned runtime distribution and durable Preparing lifecycle, including authenticated launch checks, shared cancellable downloads, restart recovery and copy-only cutover tooling. Verified The Witcher 3 AMD shared-repository launches, gameplay, saves, outage/failure recovery and rollback; remaining acceptance is tracked in STATUS.json.
