# Completed work

## 2026-12-24

- Matched the Lobby search field width to the directory rows when the browser reserves scrollbar space.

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
