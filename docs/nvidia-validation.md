# NVIDIA validation

2026-12-21, base `b761a40`. All six published games passed single-node NVIDIA
gameplay, save/settings reload and second-player isolation. The current streamer
also passed local NVENC loss recovery, input release and native capture checks.
Full registry/layout and public acceptance remain incomplete; see the gates below.

The later [approved isolated follow-up](nvidia-registry-followup.md) completed
native cold pulls, registry authorization/failures/recovery, same-host OpenArena
and standalone previous-release rollback. Its remaining limits replace the
initial infrastructure blockers described during this run.

The subsequent [Witcher same-host validation](nvidia-witcher-samehost.md) passed
embedded relay gameplay and new-save reload after a verified local installation
copy. Its disk-backed create and current-source capture findings keep broader
acceptance partial.

The host ran Ubuntu 26.04.1, kernel 7.0.0-48, RTX 5080, driver 595.112.07 and
NVIDIA Container Toolkit 1.20.3. Native and disposable CDI-container GPU checks
passed. Temporary node/front-desk state and synthetic players used the live
catalog, authenticated digest registry and shared read-only NFS installations.
No production service, catalog, installation or real player profile changed.

## Games

| Game | Gameplay | Persistence after normal Stop and recreation |
| --- | --- | --- |
| The Witcher 3 | Played Kaer Morhen with movement/camera, moving video and received audio. | Checkpoint/quicksave hashes matched; Continue loaded gameplay and Master Volume `86` reloaded. A second profile lacked those saves. A node-agent restart preserved the running game and stream. |
| OpenArena 0.8.8 | Played `oa_dm1`, moved, aimed, fired and added a bot; received audio. | `nvproof.dm_71` and config hashes matched; actual demo playback and sensitivity `7.41` reloaded. Second profile lacked both artifacts. |
| Minecraft 1.21.11 | Created and played `nv proof a`, moved, jumped and dug; received audio. | World `level.dat` and options hashes matched before reopening. World reopened and FOV `90` reloaded; second profile had no world and default FOV. |
| HoloCure | Played Amelia Watson on Grassy Plains; 30-second run, 12 kills, score `2325`, with movement and received audio. | Weapon Limit rank `1`, Music Volume `0.1` and settings persisted; second profile had rank `0`, music `0.4` and default name. Raw-save exception described below. |
| Cyberpunk 2077 | Phantom Liberty start reached playable Dogtown with movement/camera and received audio. Saving succeeded after the opening call ended. | Both quicksave and settings hashes matched. Continue loaded the saved quest/scene and Master Volume `85` reloaded. Second profile had no saves and volume `100`. No crash reproduced. |
| Warcraft III 1.26.0.6401 | Played Booty Bay, selected a Wisp and issued a movement order; received audio. | `nvproof.w3z` and Warkey config hashes matched. Named match loaded; Inventory Hotkeys retained `Num7 → K` and correctly started disabled. Second profile lacked the match and binding. |

All six resolved the published digest, selected the NVIDIA GPU and validated
`nvh264enc` with DMA-BUF/OpenGL. All six software mounts rejected actual write
probes as UID 1000 using NFSv4.2; separate player mounts accepted saves.
Gameplay used standalone direct WebRTC. Fresh registered launch/control passed,
but this run does not accept registered public playback or physical audibility.
Published game images contain their existing streamer; current-source streamer
checks below were separate and do not establish a deployment of the new binary.

HoloCure's first recreation expanded `completedStages` from four to thirteen
empty stage entries and rewrote `holoCoins`/`randomMoneyKey`. Existing stage
entries and the upgrade survived. A further stable cycle changed only the two
currency fields, matching the established [functional persistence exception](amd-five-validation.md#holocure-save-hash-exception).
Settings matched byte for byte. The raw save did not retain an identical hash;
no save was edited to force one.

## Current streamer and packaging

Four 30-second synthetic NVENC runs at 1280×720/60 used the **same current binary**:
two without injected loss and two with seeded 0.05% loss inside disposable
container network namespaces. This is a smoke check, not a revision comparison
or endurance result. Across 591 input samples there were zero input timeouts,
zero freezes and no decoded-frame gap over 100 ms. Per-run input-to-decoded-frame
p95 was 63.2–76.4 ms. Each loss run observed one NACK and one recovered RTX packet.
Closing the data channel released held W and left mouse before HTTP teardown in
all four runs, confirmed by native X11 release events. No physical display
latency or public-route claim follows from these measurements.

Native GNOME Wayland capture used NVENC; live 1280×720/30 and 1920×1080/60 settings
decoded at the requested dimensions. The mostly static desktop supplied about
15 fps, so this does not prove 60 fps desktop throughput. Viewer replacement
ended the old session; deleting its stale URL returned 404 without stopping the
new viewer. Normal deletion ended the new viewer and shutdown completed within
one 20 ms polling interval.

A fresh portal state timed out unanswered consent after 60 seconds. During a
later pending offer, agent SIGTERM cancelled capture and emitted a real portal
`Session.Close`; shutdown completed within one 20 ms polling interval. This
accepts timeout and shutdown cancellation, not every registered viewer-revocation
path or preemption of a hung native driver.

The alpha.1 and freshly built validation archives passed checksums, loader checks
and listener startup in clean Ubuntu runtime-only NVIDIA containers without a
compiler/Rust toolchain. Those containers had no desktop portal. Full clean
native GNOME installation and prerelease publication remain unaccepted.

Go race suites/builds for node-agent and front-desk, protocol/repository tests,
Rust build/format/Clippy, 131 regular Rust tests, the driver-mismatch integration
test and all six separately enabled plugin/device tests passed. Viewer unit
suites passed 112 and 31 tests; viewer browser checks passed 11/11. Front-desk
browser checks passed 19/19 after fixing a test race: wait for React to detach
the fullscreen hint after native fullscreen exits. Production behavior was unchanged.

## Registry scope and remaining gates

Authenticated manifest HEAD returned 200 with the expected digest for all six
games; the reader upload probe returned 401. Each game pulled from the registry
before its initial launch. This used the existing engine, not an empty dedicated
Docker/containerd store. Execution tracing observed cached Witcher/OpenArena/
Minecraft/HoloCure recreations without Docker pull; tracing later failed with a
ptrace I/O error. No equivalent transport trace covers later Cyberpunk/WC3 cycles.

- The approved native follow-up passed the available isolated-engine failure,
  recovery, digest, disk, cancellation and standalone rollback checks. Same-host
  OpenArena and synthetic NFS passed. The strict Witcher same-host layout remains
  blocked by a non-exportable overlay installation and insufficient space for a
  full copy. See the [follow-up scope](nvidia-registry-followup.md#limits-and-observations).
- Two-node sequential writable-NFS save/load needs a second native launch node;
  its connection is unavailable. Synthetic local player volumes do not satisfy it.
- Public HTTPS/TURN services were stopped when inspected. No deployment/startup
  was performed, and external-browser acceptance remains pending.
- Physical speaker audibility, touch, Windows, WebKit, endurance and publishing
  gates remain outside the completed NVIDIA checks.

## Evidence and cleanup

[Sanitized evidence](nvidia-validation.json) records exact digests, save hashes,
media samples, binary hashes, synthetic measurements and remaining gates. Private
screenshots, logs and synthetic saves remain in `.local/nvidia-acceptance-20261221/`.
Complete remaining synthetic profiles were archived, compared against read-only
source mounts and checksummed before removal; Witcher gameplay documents were
preserved separately. All acceptance processes, containers, networks and volumes
were removed. Only acceptance-pulled digest references/test images were removed;
preexisting tags and profiles were preserved. The temporary matching registry CA
was removed. Final repository health and catalog returned 200 with six entries.
