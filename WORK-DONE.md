# Completed work

## 2026-12-26

- Set simple viewer quality to 6 Mbps at 480p, 10 Mbps at 720p and 15 Mbps at 1080p, capped by the stream’s bitrate limit.

- Matched the phone controller pairing page to the light and dark themes and checked the contrast of its ready, invalid-link and error states.

- Fixed the Front Desk active-session status, top-left dialog close controls, and phone pairing spacing and action alignment. Matched Input, simple Stream quality, and Volume text to Statistics HUD.

- Added QR pairing for a dedicated touch gamepad in Config A and Config B. Hardened delayed viewer-channel status sync, early handshake settlement, heartbeat error teardown, viewer edit-mode handoff, profile-scoped gyro, bounded QR hostnames, and parameterized SDP Content-Type handling with unit and browser regression tests. Post-fix live container acceptance verified direct host (1026 ms neutral reset, edit-mode handoff, explicit revoke) and Front Desk TURN relay (985 ms neutral reset) SDL gamepad input, zero phone media transceivers, replay rejection, and uninterrupted playback.

- Replaced the CA-wrapped Witcher 3 and Cyberpunk 2077 rollout images with clean source-built runtimes matching `4b8e0f9` (no local development CA baked in), added optional runtime-only `upstream.ca_bundle_file` CA injection in `node-agent` for private-CA test stacks, re-verified both exact replacement digests through Front Desk on NVIDIA (TLS-verified registration, WineBus running, saved-game Continue reload with matching save hashes, live Xbox/DualSense switching, and camera input), and promoted them with image-only production catalog updates and retained rollback backups/manifests.

## 2026-12-25

- Fixed WineHQ prefix bootstrap, missing WineBus recovery and native HID hot-plug. The Witcher 3 pilot passed automatic clean-prefix setup, live Xbox/DualSense gameplay and save/reload across Front Desk container recreation on NVIDIA. Hardened bootstrap cancellation, service error handling and discovery opt-out after review.

- Fixed SDL discarding moderate first trigger presses by preserving mapped released baselines. Fresh/refreshed runtimes carry the patch with preserved SDL backends and a single stripped library plus SONAME symlink; startup, hot-swap and Front Desk reattachment regressions pass without full-travel calibration.

- Exercised node-managed controllers through an isolated two-account Front Desk deployment, including relay playback, controller isolation, profile switching, resets, restart recovery and lobby operation. Identified an initial SDL trigger-baseline discrepancy and resolved it in the runtime.

- Validated rebuilt and refreshed controller runtimes on AMD: Xbox 360, DualSense, gyro, isolated hot swapping, default Xbox startup, protected creation handles and ordered shutdown.

- Enabled node-agent virtual-controller provisioning by default with an explicit opt-out, host health checks, image compatibility validation, protected device mappings and reserved controller environment settings.

- Added opt-in production virtual-controller packaging and supervision with readiness gating, protected device creation, ordered launcher shutdown and accurate exit handling. The standalone fixture now shares the runtime supervisor.

- Simplified startup, games, lobbies and admin initial loading screens to large centered spinners; refresh icons now track active polling requests.

- Added centered loading spinners across app loading and action states, with stable button dimensions, reserved status slots, and reduced-motion support.

- Allowed touch controller placement across the full viewer area, including the top edge, without reserved toolbar space or edge gutters.

- Fixed controller settings switch sizing and heading alignment, reused hover/tap/click tooltips for icon-only information, and outlined grouped touch surfaces.

- Updated the LAN demo to the gyro-capable agent with trusted local HTTPS, fixed HTTPS launch signaling, and verified motion delivery and stale-sample reset in SDL.

- Enabled grouped controls on legacy layout migration, added opt-in DualSense phone gyro, and moved controller restart guidance into an info popover beside a reusable app-wide switch.

- Added optional controller grid snapping, sliding eight-way D-pad and overlapping Xbox/PlayStation face-button groups, and configurable downward analog-trigger travel; preserved legacy layouts and account/local persistence.

- Kept shared viewer glass defaults below per-surface variants in the CSS cascade, preserving configurable opacity in optimized builds and isolating nested surfaces.

- Extended the fixed, scroll-blended library header to desktop while retaining desktop search and keyboard access in the top bar, with the theme toggle before search.

- Kept the mobile/tablet header theme toggle ghost-styled through the transparent-to-opaque scroll transition.

- Kept the mobile/tablet library header fixed throughout scrolling and made its artwork treatment gradually resolve to the normal light/dark header without changing layout.

- Combined the full library hero with scroll-triggered sticky navigation and search/filter controls on mobile/tablet; reserved header space above pending-request notices.

- Made the landscape settings selection highlight slide between tabs using the same timing and measured positioning as front-desk administration navigation.

## 2026-12-24

- Deployed the matching Lobby search and directory row widths to Configuration B.

- Deployed the Lobby refinements to Configuration B, including stable list widths, aligned copy code, a search icon, and an explanation for member-only rosters.

- Deployed the Lobby UI refinements to Configuration B, including consistent join and leave states, a No players empty state, larger avatars, and a tooltip for the disabled Create lobby button.

- Made the Lobby fill the viewport, with independent scrolling for the directory and selected-room details.

- Deployed the flat two-column Lobby directory and selected-room details to Configuration B. Counts use a person icon, room members appear in an avatar list, and Copy code is the primary room action.

- Added Lobby entrance transitions, loading and action spinners, and autofill hints for the Create Lobby form.

- Deployed Configuration B lobbies and completed the two-account Minecraft LAN and TURN smoke using distinct offline names. Verified the password flow, cross-room isolation over both interfaces, and continued browser playback after leaving.

- Implemented opt-in, game-agnostic Configuration B lobbies with node-owned room state, an authenticated Front Desk directory, and a filtered streaming interface alongside each room bridge. Leaving detaches the room network while the game continues.

- Verified Minecraft 1.21.11 LAN discovery and joining on the Configuration B node with temporary lobby bridges. Both TURN viewers continued decoding after detachment. Temporary filtering blocked cross-room gameplay traffic on the shared streaming bridge.

- Set `target-usage=1` for RadeonSI VA-API based on the throughput and visual-quality comparisons.

- Compared VA-API target usage 1 and 3 at 1080p60 and a 15 Mbps target. The matched stills looked similar, and both live Minecraft runs averaged about 59 decoded fps at about 15.6 Mbps.

- Measured VA-API quality-level settings on the RX 6650 XT. With one reference frame, `target-usage=1` and `3` raised dual 1080p120 Minecraft throughput from about 87 to 115–116 decoded fps per stream in temporary builds.

- Tested the committed VA-API default with three and four concurrent 720p60 Minecraft sessions. Three streams averaged 59.19–59.29 decoded fps each, and four averaged 58.00–58.83 fps each.

- Set the Linux VA-API H.264 default to one reference frame.

- Measured four concurrent 720p60 Minecraft streams on the RX 6650 XT. Each averaged 58.03–58.40 decoded fps, with 34.80 Mbps of video payload across all four streams.

- Recorded [RX 6650 XT VA-API results](streamer-agent/docs/amd-vaapi-benchmark.md) for the synthetic test, OpenArena over LAN, and one and two concurrent Minecraft streams. With one reference frame, two 1080p120 Minecraft streams averaged about 87 decoded fps each.

- Animated landscape settings tab selection/content and overlay opening/closing; reduced-motion preferences disable the transitions.

- Hide the keyboard-only fullscreen exit hint on touch devices in both orientations.

- Start streaming viewers with controls hidden and reserve landscape settings space for statistics only while the strip is enabled.

- Matched the shortcut toolbar button and dropdown to the other viewer controls, including icon size, colors, hover styling, rounded shape, and glass menu surface.

- Added landscape touch settings pages with simple/full controls, compact mobile statistics, consistent video/shortcut icons, and animated icon-only desktop toolbar actions.

- Extracted a reusable viewer-glass surface primitive for the toolbar, statistics, menus, hints and controller controls, with configurable tint, opacity and blur. Production CSS retains standard backdrop filtering and reduced control opacity preserves blur strength.

- Added workload-owned Xbox/PlayStation switching to the shared viewer, with acknowledged device generation changes, matching button labels, and preserved layouts and media connections.

- Added a customizable touch gamepad to the shared stream viewer, with portrait/landscape layouts, Auto/Show/Hide, standalone local preferences and account-backed Front Desk layouts. Linux forwards WebRTC controller input to the existing workload-local virtual gamepad; simultaneous button, stick and trigger input reached the standalone SDL tester.

- Unified front-desk and standalone streaming controls in `@kumori/web-stream-ui`, with explicit simple/full modes, embedded preferences and styling, and full-mode keyboard shortcuts. Hosts retain connection lifecycle, navigation, and device history.

- Moved browser input and reset to an ordered WebSocket while retaining the HTTP API for scripts. SDL observed every edge in the rapid alternating and repeated tap checks without accumulating delay.

- Paced touch drag updates to the browser frame rate and cached control bounds for each gesture. Rapid two-finger drag profiling in Chromium reduced layout work while preserving immediate press and release.

- Paced the fullscreen controller tester at the configured display rate even while idle. The LAN viewer received and decoded about 120 fps at 1280×720.

- Made the web gamepad fit portrait and landscape screens, added fullscreen and a settings overlay, and moved analog triggers to the outer edges. Button updates supersede queued motion. The SDL tester visualizes gyro rates with a rotating cube.

- Added manual gyro sliders and phone motion input to the browser controller. The fullscreen tester displays the active profile and labeled X/Y/Z rates. Simulated phone motion reached SDL over LAN HTTPS.

- Added runtime Xbox 360, DualSense, and no-controller selection, Back/Start/Guide, and DualSense gyro input. Verified controller isolation and hot swap with two concurrent Gamescope workloads.

- Corrected the virtual Xbox 360 device's Linux button layout. L3 and R3 passed in the fullscreen SDL tester and appeared as B10 and B11 in Hardware Tester on Chromium.

- Selected embedded-viewer simple mode for user accounts and full controls for administrator accounts.

## 2026-12-23

- Added a same-origin virtual gamepad page with touch and Bluetooth input modes. Verified multitouch, analog triggers, holds, quick taps and cancellation in touch-enabled Chromium against the live container API.

- Added standalone `virtual-gamepad` and `gamepad-tester` packages. Xbox 360 and DualSense passed the loopback HTTP to fullscreen SDL input test in Kumori Gamescope containers, including independent analog triggers and neutral resets.

- Added embedded-viewer simple mode with hidden input settings, gaming/relative mouse fallback, relative touch at 125 Hz, and an accessible Low/Medium/High quality slider that respects resolution limits and selects the best available encoder.

## 2026-12-21

- Closed Configuration B (`b-external`, `accept-isolation`, `accept-cutover`) after a clean public VPS deployment (unprivileged `front-desk`, Caddy HTTPS/WSS proxy with trusted-proxy config, and coturn relay) paired with the AMD launch node: external-browser smoke passed for relay gameplay, viewer close/reconnect without stopping the workload, concurrent two-player isolation, and save/settings persistence for both players across Stop and relaunch. Recorded AMD bitrate-cap hitching observations in `invest-hitching`.

- Added responsive library pagination (20 desktop, 12 mobile/tablet) with chevron controls and search/filter resets, hid the total count, and made the phone account trigger avatar-only.

- Placed the game launch card before session history in stacked details layouts and removed the shortcut indicator from mobile/tablet search.

- Capped game details history at five recent sessions, shared the hero artwork shade beneath the details gradient, and removed save-retention metadata from the hero.

- Moved mobile/tablet search below the library filters, disabled the phone slash shortcut, and shortened the phone artwork hero.

- Kept the full artwork hero and overlaid navbar on mobile/tablet, replacing the compact session-card layout and retaining responsive search and game actions.

- Tightened hero bottom spacing, matched the library artwork crop to the details zoom start, and replaced freshness text buttons with an animated refresh icon after the timestamp.

- Aligned recent and playing library heroes with shared spacing, metadata rows and reserved status text; removed the redundant Details & display button.

- Simplified the player launch warning with a direct Stop action, removed the stream-opening footnote, linked hero titles to details, and retained modals through their closing transitions.

- Added the front-desk Dark Reader exclusion, aligned player navigation across Play/details/Lobbies, and reserved scrollbar space across page changes and modal scroll locking.

- Updated shared and static header logos with gradient light/dark symbols and monochrome artwork-overlay variants.

- Removed generated landing screenshot and recording exports from Git; retained local capture tools and gallery templates.

- Adapted the player library for mobile and tablet with a compact session card, a scrolling Library heading, and search/filters pinned beneath the measured sticky top bar.

- Adopted Crest across shared product marks, login artwork, and browser favicons; retained the original Cirrus colors and unchanged wordmark, with light app-logo/banner backgrounds, a separate dark app icon, and an aqua gradient restricted to the app logo, banner symbol, and README banner wave, softened near the banner lockup. Documented future app icon use.

- Trimmed game runtime images (dropped test binaries, stripped `streamer-agent` and docs/locales, added shared 64-bit `kumori/wine-devel` base), smoke-tested all six games on RTX 5080 over LAN NFS, pushed to the LAN registry, and pruned 11.37 GB of superseded images.
- Fixed `b-node-create-timeout` in `node-agent` (60s Docker create/probe timeouts and late-helper reaping for terminal workloads) and `b-streamer-container-capture` in `streamer-agent` (allowed Base64 `+`/`=` in `turn_url::validate` and added `warn` logging for rejected offers).
- Closed out NVIDIA published-runtime and registry acceptance across all six games on RTX 5080/NVENC (gameplay, audio, save/settings reload, isolation, isolated cold pulls, outage/failure/rollback, and same-host embedded relay playback).

## 2026-12-20

- Completed Configuration B code-review remediation (lock release around handshakes/authority replies, NACK/RTX video repair, proxy-aware login throttling, unprivileged service config, credential-dialog and stale-login fixes, save-compatibility warnings) and verified with Go/Rust/browser suites.
- Completed AMD production runtime acceptance for all six games (including HoloCure's approved raw-save-hash exception).

## 2026-12-19

- Implemented centralized digest-pinned runtime distribution and durable `Preparing` lifecycle, verified with isolated AMD registry launches, outage/failure recovery, and rollback.
- Migrated front-desk UI to Tailwind CSS v4 with Cirrus tokens and responsive player layout.
- Fixed Linux rate-only cadence ownership and independent media teardown on Stop/cancelled offers.

## 2026-12-18

- Implemented Configuration B authenticated streaming signaling, durable streamer registration (state/schema v4), temporary coturn REST credentials, and explicit relay-only embedded viewer playback; removed temporary local-viewer links.
- Documented parked [live-service game research](docs/live-service-games.md).

## 2026-12-17

- Documented the deferred [plexus administration extension](docs/configurations/C/plexus-admin.md) (`plexus-admin.v1`).

## 2026-12-14

- Implemented the single-authority Go [front-desk](front-desk/README.md) (SQLite persistence, accounts/sessions, Cirrus UI, authenticated cover artwork, outbound `node-agent` WSS management) and [execution authority protocol v1](docs/configurations/B/node-protocol.md).
- Added Warkey inventory hotkeys (`F8`) to Warcraft III and redesigned `node-agent`'s TUI.

## 2026-12-13

- Implemented standalone Go [node-agent](node-agent/README.md) (CLI/TUI, catalog-driven workloads, local user profiles, per-launch display overrides, persistent player volumes, restart recovery) and [configuration B lifecycle contract](docs/configurations/B/README.md).
- Added [configuration A deployment guides](docs/configurations/A/README.md), migrated OpenArena 0.8.8, and built matching `0.1.0-dev` Linux/Windows/viewer artifacts.

## 2026-12-12

- Implemented Linux DMA-BUF GPU preprocessing (NVIDIA EGL/GL + NVENC, AMD VA-API) with automatic CPU preprocessing fallback.

## 2026-12-07 to 2026-12-09

- Implemented [container-repository](container-repository/README.md) (YAML catalog, staged publication, Cirrus admin UI, Compose/NFS deployment), migrated it to the LAN infrastructure host, and published HoloCure, Cyberpunk 2077, The Witcher 3, Minecraft 1.21.11, and Warcraft III.
- Required constrained-baseline H.264 across encoder probes and validated Windows `0.1.0-alpha.2` D3D12 runtime-only packages.

## 2026-12-02 to 2026-12-06

- Migrated `streamer-agent`, `web-stream-client` (headless + React viewer), and shared `web` workspace (Cirrus design system, Fold brand, landing pages); added versioned Linux/Windows/viewer packaging and [configuration summary](docs/configurations/SUMMARY.md).
