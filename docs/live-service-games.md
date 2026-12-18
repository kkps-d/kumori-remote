# Live service games with shared assets

Status: low-priority future work; implementation and game testing are deferred.

Investigation: 2026-12-18. Scope is Linux containers, shared read-only game assets
and operator-provided updates. Players must not install, patch or repair game
content. No game downloads, installations, image pulls or gameplay tests were
performed. Do not download Genshin for follow-up work without a new instruction;
the workstation lacks the required disk space.

## Recommendation

Use one complete, immutable Genshin release shared over the existing read-only
software mount, plus each player's separate Wine prefix, settings and caches.
Prepare updates in an operator-only writable container, validate the result,
then publish and activate a new release through `container-repository`. Player
containers consume releases; they never run an asset updater.

This fits Kumori's distribution model. The unresolved game-specific question is
whether the fully updated client can play with its content read-only and a small,
explicit set of writable metadata paths. Documentation establishes that Genshin
has hotfix content inside its installation tree; it does not establish the exact
write permissions required by the current client. Do not claim compatibility
until those writes have been measured.

A generic writable OverlayFS over the whole game is unsuitable as the default:
it protects the shared original but still permits private game updates and asset
duplication. The desired boundary is stronger: assets are read-only in the
player's effective game view, and only identified non-content state is writable.

## Evidence that affects the design

- HoYoverse's error guide places `DownloadError.log` inside
  `GenshinImpact_Data/Persistent`. This is evidence of writable runtime state
  under the installed game, not a complete directory classification.
  [Official error guide](https://support.hoyoverse.com/hc/en-us/articles/52089434317593-How-do-I-fix-common-game-errors-and-error-codes).
- A community hotfix tool describes login-time content patches in that same
  `Persistent` subtree and separates resource, data and silence revisions.
  Consequently, shipping only the launcher-updated executable and base assets
  is insufficient as a release definition. These details are community evidence,
  not a supported publisher integration API.
  [Hotfix tool documentation](https://github.com/GesthosNetwork/GI-Live-Hotfix-Downloader/).
- Heroic documents stock Proton with umu for Genshin. Proton's issue tracker
  records version-dependent login/environment and cutscene regressions. A
  published asset snapshot must therefore be accepted with its selected runner,
  runtime, region and GPU configuration; current compatibility remains unverified.
  [Heroic guide](https://github.com/Heroic-Games-Launcher/HeroicGamesLauncher/wiki/Anime-Games),
  [Proton issue 9463](https://github.com/ValveSoftware/Proton/issues/9463).

## Player filesystem

| Data                                                    | Ownership and access                                                                                |
| ------------------------------------------------------- | --------------------------------------------------------------------------------------------------- |
| Executable, DLLs, base bundles, voice/video packs       | Operator release, shared read-only                                                                  |
| In-game hotfix bundles and associated release manifests | Operator release, shared read-only; include them in every accepted snapshot                         |
| Wine registry, game login state, preferences            | Private persistent player storage                                                                   |
| Shader caches and logs                                  | Private writable storage; disposable where appropriate                                              |
| Client-generated revision/check bookkeeping             | Classify by tracing first; narrowly scoped writable copies only if required and not content updates |
| Download archives, patch staging, repair tools          | Operator workspace only; absent from the player update flow                                         |

Do not mount all of `Persistent` writable. It contains content, so that would
move hotfix distribution back into each player's session. Conversely, making all
of it read-only may break logs or bookkeeping even when no patch is needed.
The acceptance task is to distinguish those cases, including temporary files,
atomic renames and resource checks during login, region changes and gameplay.

Preferred implementation order:

1. Try the complete installation directly on the read-only software mount,
   with the Wine prefix and normal user directories in the player volume.
2. If necessary, construct a game-specific runtime view: shared asset subtrees
   remain read-only, while an explicit allowlist redirects logs/settings/metadata
   into private storage. Large files remain shared. Test both direct writes and
   rename/unlink behavior; a writable parent can permit asset replacement even
   when the existing file is read-only.
3. If the game requires a mixed directory, use narrowly scoped private metadata
   files with read-only asset entries, or a host-prepared mount view. If required
   operations cannot be separated from content mutation, report the strict
   shared-assets layout as unsupported for that client build. Do not silently
   fall back to a per-user installation or updater.

The existing [Warcraft launcher](../container-repository/images/wc3/start-wc3.sh)
shows a symlink-based directory view, but its writable directory skeleton is not
proof of strict content immutability or Genshin compatibility. Generate runtime
links after mounting. Repository publication accepts only relative symlinks that
resolve within the installation, so published links cannot point into a player's
prefix. Hardlinks are also inappropriate: they cannot span the NFS/player-volume
boundary and would not isolate writes to shared inodes.

Keep private metadata derived from a release under a release-specific directory.
Regenerate it on a new release rather than copying old revision markers over new
manifests. Preserve account state and settings separately; never publish a
logged-in operator prefix or distribute its tokens/device identity to players.

## Central update pipeline

```mermaid
flowchart LR
    Update["Operator update container\nwritable private workspace"]
    Validate["Complete launcher patch + hotfixes\nverify clean read-only player launch"]
    Publish["Repository staging\npublish immutable release"]
    Activate["Activate accepted release\nnew workloads pin its identity"]
    Players["Player containers\nshared read-only assets + private state"]
    Update --> Validate --> Publish --> Activate --> Players
```

1. Prepare a writable candidate on an operator-controlled machine with enough
   space. Use official HoYoPlay to install/update/repair it; complete in-game
   resource updates in an isolated operator acceptance session. This is a future
   operator procedure, not an instruction to download anything now. Keep the
   updater separate from player containers and repository administration.
2. Close the updater/game before freezing the candidate. Include base assets,
   selected voice packs and current hotfix content. Remove login state, logs and
   machine/player caches. Validate from a fresh player prefix so success cannot
   depend on an operator's cached resources.
3. Create a release record covering the base client, region/channel, hotfix
   revisions, language packs, tested runtime image and write-path policy. Give
   each changed snapshot a new `software_version`, including hotfix-only changes.
   Use an operator-generated checksum manifest for preparation verification;
   repository publication itself checks paths, not content completeness/hashes.
4. Publish staging under the new version and validate the exact read-only NFS
   installation with two independent player profiles. The player flow should
   launch the tested game entry point; validate whether direct launch works.
   If a launcher is required, it must not offer a working patch/repair path or
   mutate content. Hiding an update button is not sufficient enforcement.
5. Activate only after acceptance. New workloads use that release; existing ones
   retain their pinned version path. Never modify a published directory or retarget
   its files while containers use them. Retain old versions until all starting,
   running, stopping and recovering references are gone.
6. When the publisher requires a newer patch, pause new launches while preparing
   it. Do not send players to HoYoPlay to resolve the mismatch. If existing sessions
   also become incompatible, inform players and arrange a bounded stop/relaunch;
   an immutable snapshot cannot force the live service to accept an old client.
   Retaining old files is not a guarantee that gameplay rollback remains possible.

Base-version updates and in-game hotfixes need the same operator ownership.
Pre-downloads do not establish readiness: perform the final resource check after
publisher maintenance. A new hotfix can invalidate a release during the day,
so scheduled/operator canary checks and an update-unavailable flow are needed.
Checking the launcher version alone cannot detect every such change. Unexpected
asset downloads or asset write attempts must fail acceptance and trigger operator
investigation; game/launcher Internet access remains necessary for authentication
and gameplay, so blanket network blocking is not an update solution.

## Fit with the current code

The [Docker adapter](../node-agent/internal/linuxhost/docker.go) already mounts
software read-only over NFS and persists a separate player volume. Workloads
record their selected catalog entry, and their software volume identity includes
the export path. The [repository](../container-repository/DESIGN.md) already
provides staging, immutable installation publication and active-version selection.
These mechanisms can distribute complete operator-prepared snapshots now.

Missing pieces are a Genshin runtime with verified writable-path policy, the
operator update/acceptance procedure, admission maintenance gating and release-use
protection before deletion. The repository currently neither tracks workload
references nor prevents an administrator deleting an installation in use. Catalog
revision checks reject stale launch intent but do not implement a maintenance
switch. Enforce maintenance at the execution authority as well as the UI so local
CLI launches and pending commands cannot bypass it.

The catalog accepts exactly one software mount and one player mount. A runtime
view built without new mounts could keep that contract. Additional nested bind
mounts or host-prepared filesystem views require an explicit node-owned adapter
proposal; do not expose arbitrary mounts through player launch arguments or grant
mount privileges to game processes. Implementation remains deferred.

Pin Proton, umu and the Steam Runtime as operator-managed dependencies too. Set
an explicit `PROTONPATH`, provision runtime files ahead of player launch, and
verify automatic downloads are disabled for the exact pinned umu build. The
project documents `UMU_RUNTIME_UPDATE=0`, but a recent report disputes its behavior;
a flag alone is not acceptance evidence. Keep mutable runtime locks/caches separate
from shared binaries. Nested Steam Runtime startup and GPU/PipeWire access under
Kumori's Docker policy still need validation.
[umu manual](https://github.com/Open-Wine-Components/umu-launcher/blob/main/docs/umu.1.scd),
[update-control issue](https://github.com/Open-Wine-Components/umu-launcher/issues/743).

## Why not a writable overlay for every player?

It makes arbitrary game-tree writes work by hiding shared files behind private
copies. That allows private patches and stale manifests, contrary to operator-only
updates. OverlayFS may copy a whole file on a write, so a small patch to a large
archive can consume substantial per-player space. Its writable upper layer needs
a suitable local filesystem; NFS is unsuitable as an upper layer. NFS lower-layer
compatibility still needs validation on the selected kernel/filesystem combination.
[Kernel OverlayFS documentation](https://docs.kernel.org/filesystems/overlayfs.html).

A disposable writable overlay can be useful later for tracing runtime mutations
on an operator test machine, but is not the production content policy. Do not
reuse its upper layer against a different base release. Read-only overlay layers
are another possible operator packaging optimization; deleted-file handling and
repository publication compatibility need a separate design. Start with complete
snapshots and selective writable state.

## Storage and remaining validation

Players store prefixes and permitted caches/metadata, not full asset copies.
Central storage must still accommodate the active release, candidate, patch/unpack
temporary files and retained releases. The current repository storage does not
promise reflinks or deduplication. Never update a hardlinked staging clone in
place: it could modify a live release. Verified filesystem snapshots/reflinks may
reduce future preparation costs where the storage supports them. No fixed space
budget is established without measuring an actual release/update.

When sufficient storage is explicitly made available, acceptance must cover:
read-only assets through world entry, gameplay and cutscenes; all attempted writes
and fallback downloads; voice packs and hotfix completeness; two-user isolation;
container recreation and release changes; an interrupted central update; and an
unexpected publisher hotfix with launch gating. Confirm published files remain
unchanged and private storage contains no downloaded game bundles.

Public B signaling/TURN remains an existing prerequisite for public playback
acceptance. No game-runtime or filesystem-mount tests ran here; Docker daemon
access from this session was denied. Research and document validation do not prove
Genshin can run with the proposed read-only layout.
