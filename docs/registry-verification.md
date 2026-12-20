# AMD registry verification for The Witcher 3

Run The Witcher 3 on AMD only. Verify that one Play action retrieves the published runtime, starts interactive gameplay and preserves a synthetic player's progress after container recreation. NVIDIA testing belongs to the [separate handoff](registry-nvidia-handoff.md).

## Setup

Use the reviewed worktree including uncommitted fixes. Record the revision, patch identifier, runtime digest and installation version. Use disposable native Linux amd64 Docker storage, test credentials and two synthetic players. Reserve a clean engine for each cold launch. Never prune a shared engine.

Use the existing repository server and the current AMD machine. Before testing, confirm access, available ports, free space, active workloads and the published Witcher 3 installation. Keep connection details and credentials outside tracked files.

Run the candidate catalog and registry on the existing server with separate ports, test credentials and a copy of catalog state. Reuse the existing read-only NFS export without changing it. On the AMD machine, isolate the test Docker engine, agent identity, state, Front Desk and player volumes. Confirm the test endpoints and storage paths before injecting failures. If isolation is unavailable, record the affected checks as blocked.

 Verify AMD DRM card and render access, TLS trust for Docker and the agent, and NFSv4.2. Follow the [registry guide](../container-repository/docs/registry.md) and [game requirements](../container-repository/images/witcher3/README.md). Use the actual published digest in place of any example value.

## Test sequence

1. **Access.** Publish as the publisher. On a separate disposable engine verify node credentials can pull the digest and cannot push a throwaway tag. On the clean game node, sync the catalog and confirm the image remains absent.
2. **First launch.** Press Play once in Front Desk. Observe Preparing, Starting and Running through workload events. Resolve the published digest to its local image ID and compare that ID with the running container’s image ID. Verify the game uses the selected AMD GPU and streams moving video, sound and responsive input during gameplay. Menu playback alone fails acceptance.
3. **Storage and cache.** Inspect the read-only NFS mount at `/opt/witcher3` and the writable local volume at `/home/player/.wine-witcher3`. Save distinctive progress and change a setting. Stop normally, confirm container removal and relaunch as the same player. Require a new container, a live manifest check, no layer download, and successful reload of both progress and setting. Verify the other player cannot see the save.
4. **Failures.** With one game running, interrupt only the test registry. Verify cached and uncached new launches fail, the existing stream continues and Stop works. Restore access and retry. Follow the [failure checklist](../container-repository/docs/registry.md#acceptance-and-rollback) for denied access, missing manifests, timeouts, disk limits, shared downloads, cancellation, restart and a changed digest. Use a bounded disposable disk for disk pressure. Confirm cancelled games never start.
5. **Rollback.** Rehearse the documented restoration on copied state. Verify the previous release launches and retains the test save. Remove only resources created for the rehearsal. Confirm the original services remain healthy and player volumes are untouched.

## Evidence and decision

Capture sanitized event times, registry requests, image and container IDs, mount modes, GPU activity, save reload and isolation results. Mark each check pass, fail or blocked with the reason. Require all checks to pass for AMD acceptance with a shared repository. Same-host AMD operation remains unverified. Report NVIDIA independently.

## Open questions

None. Server access and isolation are prerequisites to verify before the run.
