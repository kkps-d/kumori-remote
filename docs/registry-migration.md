# Centralized game images

Build each game runtime once and distribute it through the container repository. Use the same repository software on a shared server or on the node itself so the two setups stay consistent.

## In scope

- Require the container repository for game definitions, installation files and runtime images.
- Add a private image registry alongside the catalog and read-only NFS service.
- Replace [per-node builds and imports](../node-agent/docs/new-node.md#configure-runtime-registry-access) with pulls of the image selected by the catalog.
- Keep standalone operation without node-plexus through the same repository deployment.
- Require a live registry check for every new launch. If the registry is unavailable, block the launch even when the exact image is cached. Running games continue.
- Pull images on demand. A catalog refresh downloads no images. After the registry check succeeds, reuse the exact cached image or pull it if missing.
- One Play action starts the download and launches the game automatically. Show **Preparing** during the download. A cached launch skips this step.

| Launch conditions                     | What the player sees                  |
| ------------------------------------- | ------------------------------------- |
| Registry online, image missing        | Play → Preparing → Starting → Running |
| Registry online, exact match cached   | Play → Starting → Running             |
| Registry unreachable, any cache state | Play → Registry unavailable           |

## Migration decision

Use one coordinated cutover. The new release rejects local tags immediately. Schedule a maintenance window for the switch and keep the previous release available for rollback. There is no compatibility mode.

The agent already requires the repository for catalog access and installation files. There is no local catalog backend to remove. Preserve [standalone enrollment](../front-desk/README.md), local controls, player saves and the existing workload recovery rules.

## Implementation plan

### 1. Publish one runtime end to end

Add a persistent private registry to the [repository deployment](../container-repository/README.md). Set up TLS, publisher credentials and pull-only access for nodes. Keep secrets outside tracked files. Document how the Docker daemon and agent trust the registry on both shared and single-machine setups.

Extend the [build workflow](../container-repository/scripts/build-images.sh) to push a Linux amd64 runtime and capture its digest, the identifier for the exact published image. Verify that a clean node can pull it and cannot push. Keep game files on read-only NFS.

### 2. Enforce the image contract

Use the existing `container_image` field with a registry host, repository path and SHA-256 digest. Update the [schema](../container-repository/schema/software.schema.json), publisher, admin forms, examples, fixtures and [agent validation](../node-agent/internal/agent/catalog.go) together. Bind registry credentials to the configured trusted host.

Test valid digests, local tags, malformed references and untrusted hosts. Confirm a rejected entry cannot trigger a pull or send credentials to another host.

### 3. Make preparation visible and cancellable

Extend the [control protocol](../control-protocol/codec.go), [Front Desk transitions](../front-desk/internal/server/snapshots.go), player UI and node CLI/TUI to support Preparing. Keep a single workload ID from Play through Running. Cover direct starts from cache and snapshots that skip short-lived states.

Persist preparation across agent restarts. Recheck the cache and resume pending work within its original timeout. Test repeat Play, reconnect, Stop during download and a late pull completion after Stop. A cancelled workload must never start.

### 4. Pull on demand

For each new launch, check access to the selected manifest by digest with a bounded, authenticated registry request. Distinguish registry outages, access denial and missing images. Reject launch on failure. Keep Stop and existing sessions available.

On a cache miss, pull outside the workload reconciliation loop. Share concurrent downloads of the same digest while keeping cancellation independent for each workload. Give preparation its own timeout. Start the [game startup timer](../node-agent/internal/agent/commands.go#L202) only once the image is ready. Preserve [platform checks and launch by local image ID](../node-agent/internal/linuxhost/docker.go) with `--pull never`.

Verify that a download longer than the default 180-second startup window can succeed, other workloads remain responsive, and a repeat launch checks the registry without downloading layers. Test a full disk, failed pulls, registry outages on both cache paths and recovery.

### 5. Rehearse and cut over

1. Publish all required runtimes. Prepare a mapping from each game version to its verified digest. Flag ambiguous local tags for review. Validate a migrated copy of the catalog before touching the live one.
2. Replace per-node build instructions with registry setup. Run module builds and tests, then rehearse fresh and cached launches on both deployment layouts. Verify new game versions pull the expected digest and existing saves still load.
3. Pause new launches, let sessions drain and back up the catalog, configuration and durable service state. Retain the prior binaries and local images. Switch the catalog, repository, Front Desk and agents together.
4. Before reopening access, verify catalog sync, a first launch, a cached relaunch and Stop. If checks fail, stop test workloads, restore the previous release and matching state together, and verify the old launch path. Preserve player data throughout.

## Implementation

The worktree implementation and copy-only migration commands are described in the
[registry operator guide](../container-repository/docs/registry.md). Live cutover and
real-engine acceptance remain operator review steps.

## Open questions

None remain for the implementation plan.
