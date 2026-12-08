# Completed work

## 2026-12-08

- Made encoder startup probes and the live pipeline require the browser-selected constrained-baseline H.264 profile, so incompatible baseline output is excluded. Linux, Windows, and viewer CI passes; matching `0.1.0-alpha.2` packages run outside the repository and stream real D3D12 video at native 60 FPS. The inactive-video-answer check remains deferred.
- Fixed the Windows-only unused-parameter build failure and stale distribution-guide paths on `codex/windows-validation-artifacts`; Linux, Windows, and viewer artifact CI passes.
- Verified matching Windows agent/viewer checksums and metadata, runtime-only startup, Python hosting at `/`, real keyboard/mouse/cursor input, Chrome pointer-lock acquisition/release, live settings, reconnect/reload, and receiver audio rendering across output switches. Remaining manual checks and the Microsoft CPU playback failure are tracked in `WORK.md`.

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
