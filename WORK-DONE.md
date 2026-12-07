# Completed work

## 2026-12-07

- Recorded the agreed [container repository scope](container-repository/DESIGN.md), including Git-distributed build definitions, manual versions, separate software/player storage, an admin web UI and implementation milestones.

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
