# NVIDIA isolated registry follow-up

2026-12-21, base `b761a40`, following explicit approval of the narrower native
setup. The available isolation, failure/recovery, same-host OpenArena and
standalone rollback checks passed. The complete Witcher same-host handoff remains
blocked by installation storage; public and other platform gates remain separate.
Hardware and initial six-game evidence are in [NVIDIA validation](nvidia-validation.md).

The later [Witcher same-host run](nvidia-witcher-samehost.md) resolved installation
capacity and passed published-runtime embedded relay gameplay/new-save reload.
It records remaining disk-backed create, current-source capture and New Game
findings; complete acceptance remains partial.

## Accepted results

| Check | Result and scope |
| --- | --- |
| Empty native client | Dedicated Docker and containerd stores began with zero images/containers. Witcher pulled the published `91465c5f…` index from the shared registry without importing a local tag, resolved config `f270ec4e…` and reached Running. Browser video/input subsequently worked through the isolated bridge. |
| Actual registry roles | A disposable registry and copy of the production nginx TLS/auth policy accepted publisher D1/D2 pushes. Actual reader Docker push received HTTP 401; reader cold pull succeeded. Credentials were test-only. |
| Manifest failures | Denied access, missing manifest, offline endpoint and a ten-second request timeout rejected new Play actions. Failures targeted only the test gateway. |
| Existing stream during outage | Cached Witcher and uncached OpenArena launches were rejected while the existing Witcher stream continued at 60 fps with progressing audio. Local Stop worked while the test registry remained unavailable. |
| Shared download cancellation | With a deterministic manifest gate, stopping one waiter left the other Preparing. Stopping both prevented either game from launching. |
| Restart and timeout | Restart during Preparing retained the original deadline and resumed to Running. A separate preparation timeout failed before container creation. |
| Bounded disk pressure | A real pull failed with ENOSPC inside a 32 MiB test Docker filesystem, before game creation. Raising only that test limit to 5 GiB let the same synthetic player reach Running and stop normally. |
| Changed digest | D2 differed by a label while entrypoint, Cmd, environment, user and workdir matched D1. The node selected D2, retained the player volume, loaded the earlier save/settings and created a new in-game quicksave. An explicit absent-reference retry issued an actual manifest GET; the already-cached config blob was reused. The separate bounded-engine recovery also pulled D2. |
| Synthetic NFS | NFSv4.2 software write rejection, writable-player save, symlink, locking and container recreation passed after approved module loading. This is not two-node acceptance. |
| Same-host OpenArena | A second independent empty client store pulled the runtime from the node's registry and used its local read-only NFS export. All 50 software checksums matched. Actual movement, aiming, firing and received audio passed at 60 fps without observed freezes. |
| Same-host cache/save/isolation | Cached recreation issued authenticated manifest HEAD 200 with zero blob GETs in actual gateway logs. Demo/config hashes matched; the recorded demo played and sensitivity `7.42` reloaded automatically. A second distinct player volume lacked both artifacts. |
| Previous-release standalone rollback | Built `edfb544` locally, launched its local-image path, drained it and backed up matching state/config/catalog. The tracked copy-only migration tool prepared a separate current-state copy. After a current launch/Stop, restoring the previous binary/config/catalog/state retained node/state/player identities and the original player volume. The D2-created quicksave hash survived and Continue loaded it with gameplay input, 60 fps and nonzero audio. |

The copied registry's D1 manifest is `1c147237…`, config `f270ec4e…`; D2 is
`ec0b5924…`, config `8417f884…`. These platform manifests differ from the original
published OCI index. [Machine-readable evidence](nvidia-registry-followup.json)
contains full identifiers and scope-specific outcomes. D2 was a rehearsal
artifact; nothing was published to production.
Game checks used the published runtime's streamer. Current-source streamer
acceptance remains separate in the initial NVIDIA report.

## Limits and observations

Witcher's preserved local installation is inside an overlay filesystem that
kernel NFS cannot export. A full approximately 60 GiB copy exceeds the available
filesystem capacity. OpenArena's locally prepared files allowed a real same-host
check, but do not close the strict Witcher same-host requirement. No Docker
underlying image-store directories were exposed to work around that limitation.

Faults were injected through the isolated gateway, not into production. Cold
hardware launches here used node CLI controls; initial registered launch and
automated Front Desk browser checks are separate evidence. Standalone rollback
does not accept a deployed Front Desk/HTTPS/TURN cutover. The complete two-layout
Witcher handoff therefore remains partial.

The first D2 fixture accidentally inherited a probe entrypoint and exited; the
corrected artifact passed runtime-config equality checks before acceptance.
During setup the storage smoke found `docker0` absent. Its configured device and
address were restored, and the smoke passed without restarting the default
daemon. Subsequent test engines used distinct bridges with firewall/forwarding
mutation disabled. These setup observations are retained separately from product
failures; no production code was changed.

The public HTTPS/TURN containers were rechecked and remain stopped, with the
front desk inactive. A second native launch node is unavailable. External public
media, sequential two-node NFS, a clean native GNOME installation, physical
audibility/touch, Windows/WebKit, endurance and publishing gates remain unaccepted.

## Cleanup

Eight complete synthetic profiles were archived, compared against read-only
source mounts and checksummed before removal. Exact rehearsal manifests/configs,
coherent rollback backups, logs and screenshots remain privately under
`.local/nvidia-acceptance-20261221/native-rehearsal/`.

All three native test engine/containerd pairs, applications, containers, volumes,
temporary bridges and stores were removed. The disposable NFS build image was
removed; preexisting images/profiles and the default daemon were preserved.
`nfsd` was unloaded successfully, restoring its prior state. Only the preexisting
Portainer container remained running locally. Repository health and catalog
returned 200 with six entries. Production catalog, installations and services were
unchanged.
