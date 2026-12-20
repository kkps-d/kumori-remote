# AMD production validation — remaining five games

2026-12-20, base `32fb291`. **AMD validation complete: all five games accepted. The user
accepted HoloCure’s raw-save-hash exception because its settings and upgrade
persist correctly.** The Witcher 3 was already accepted. NVIDIA remains outside scope.
No runtime code, production binaries, catalog or shared installation changed.

Dedicated temporary node-agent instances used production catalog/registry access,
temporary state and synthetic players `synth-a`/`synth-b`. The resumed gameplay
checks ran one game at a time. Real player volumes and deployment state were not
modified. Published digests were unchanged between the initial and resumed runs.

## Per-game results

| Game/version | Result | Gameplay and persisted state | Reload and isolation |
| --- | --- | --- | --- |
| OpenArena 0.8.8 | Pass | Played `oa_dm1`, moved and turned the camera, received moving video and nonzero audio. Recorded `amdproof.dm_71`, set sensitivity `7.31` and wrote `amdproof.cfg`. | Demo/config hashes matched after normal Stop and recreation. Demo playback and console sensitivity `7.31` confirmed in-game. Second player lacked the artifacts and changed sensitivity. |
| Minecraft 1.21.11 | Pass | Created `amd proof a`, used keyboard/mouse gameplay, saved/quit and changed FOV to `89` (`fov:0.475`). Nonzero audio confirmed after unmuting. | World `level.dat` and settings hashes matched before reopening the world. World reopened and Options displayed FOV `89`. Second player lacked the world and changed setting. Gameplay evidence is from the initial run; cached relaunch was completed in the resumed run against the same digest. |
| HoloCure initial | Accepted with user-approved raw-hash exception | Played Amelia Watson on Grassy Plains, including movement/mouse input and nonzero audio. Completed a 33-second run, 25 kills, score `3380`; then bought the native free Weapon Limit upgrade to rank `1`. Set Music Volume to `0.1`. | Weapon Limit rank `1`, coin balance `0` and the low music slider reloaded in-game. Settings file hash matched. Second player had Weapon Limit rank `0`, Music Volume `0.4` and default player name. The raw save hash changed as explained below. |
| Warcraft III 1.26.0.6401 | Pass | Played Booty Bay, selected units, issued a movement order and used keyboard menus, with moving video/nonzero audio. Saved `amdproof.w3z`; saved inventory binding `Num7 → K`. | Match-save and `containerz-warkey.ini` hashes matched after recreation. Loaded the named match and opened Inventory Hotkeys to confirm `K`. Remapping correctly starts disabled. Second player had neither save nor binding file. |
| Cyberpunk 2077 initial | Pass | Reached playable Dogtown through the Phantom Liberty start; moved and turned the camera, received moving video/nonzero audio, completed the opening call and created `QuickSave-0`. Set Master Volume to `85`. | Quicksave and `UserSettings.json` hashes matched after recreation. Continue loaded the saved Dogtown scene; settings UI confirmed `85`. Second player had a distinct volume, zero saves and default Master Volume `100`. |

All five matched the local image resolved from the published digest reference.
Software volumes used NFSv4.2, mounted read-only and rejected write probes; player
mounts accepted writes. AMD selection and `vah264enc` DMA-BUF/VA-API validation
were confirmed. Normal Stop removed containers; relaunch created new IDs.

## Cached relaunch evidence

Five serial cached Stop/Play cycles used the production node-agent under
`strace -f -e trace=execve`. Every cycle removed its old container, accepted Play,
created a new container and recorded **zero Docker pull executions**. Container
creation explicitly used `--pull never`.

Successful production admission requires `CheckRegistry` to complete an
independent live authenticated manifest **HEAD 200** with the expected digest
before resolving the cached image. The checked source path is
`node-agent/internal/agent/commands.go` → `CheckImage` → `CheckRegistry` in
`node-agent/internal/agent/registry.go`. Image transport is exclusively the Docker
pull path in `node-agent/internal/linuxhost/registry.go`. Together, admission and
execution tracing establish live manifest validation and zero scoped blob
transport; these were not inferred merely from a fast launch. Independent direct
HEAD probes also returned 200 in the initial run.

Registry server traffic was **not** recorded, and TLS was not intercepted.
The trace process later failed with a ptrace I/O error after all five cache
cycles completed. The temporary node was restarted with its same isolated state;
game-specific checks continued normally. Sanitized interval results are retained
in the [machine-readable evidence](amd-five-validation.json).

## HoloCure save-hash exception

The completed-run/shop trial reproduced a raw `save_n.dat` hash change across
recreation. Comparing its base64-encoded JSON before and after found changes
**only** in `randomMoneyKey` and `holoCoins`. Every other saved field was identical,
including the purchased Weapon Limit rank. The settings file matched byte for
byte. The shop displayed the same zero coin balance and the purchased rank after
relaunch; the settings UI retained the changed music slider.

The evidence includes both raw file hashes and matching canonical hashes of all
other saved fields, with the two exclusions named explicitly. This is evidence
of functional persistence and a game-controlled save rewrite, not evidence of
lost progress. It does **not** satisfy the original literal requirement that the
entire save file retain an identical hash. The user explicitly accepted this exception on 2026-12-20 because the
settings and upgrade persist. It no longer blocks AMD acceptance. No runtime
change or save-format alteration was made to force a matching hash.

## Cyberpunk investigation

The initial black stream plus `REDEngineErrorR` process did not establish a crash;
that earlier characterization is corrected here. In the isolated retry, the
main `GameThread` remained running, the report queue was empty and memory
pressure was low. The shipped DXVK/VKD3D DLL hashes matched the runtime's bundled
copies. VKD3D pipeline-cache generation/flush messages continued during loading.

The black transition resolved into playable Dogtown without changing the image
or installation. Quicksave, normal Stop, recreation, saved-scene reload, volume
setting reload and second-player isolation subsequently passed. No crash was
reproduced. Loading/pipeline-cache activity explains why the earlier observation
was insufficient; this run does not prove the cause of every possible black
stream. The opening call temporarily prohibited saving; a quicksave succeeded
after it ended.

Some initial menu automation was unreliable. Explicit keyboard/relative-mouse
messages over the viewer's WebRTC input channel completed the checks. Viewer
muting initially produced zero measured audio energy; explicit unmuting produced
nonzero energy. These observations are not treated as game audio defects.

## Evidence and cleanup

[Sanitized JSON](amd-five-validation.json) contains production digests, file
hashes, cached-cycle outcomes, media samples, isolation and cleanup results.
Local screenshots/helper scripts remain in `.local/amd-five-validation/` and
`.local/amd-five-resume/`; they are not portable tracked evidence.

Normal Stop removed all temporary containers. Label-scoped cleanup removed every
synthetic software/player volume; final counts were zero containers and zero
volumes for the resumed node, and its temporary state directory was removed.
The initial node's cleanup was already verified. Viewer processes/tabs were
closed. Repository `/healthz` returned 200 and the catalog returned six entries.
Existing TURN and HTTPS front-desk containers remained running; neither has a
Docker health check. Public streaming acceptance was not rerun.
