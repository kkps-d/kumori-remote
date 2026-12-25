# Cyberpunk 2077 runtime

Build the entire runtime chain from the repository root:

```sh
bash container-repository/scripts/build-images.sh
```

This produces `kumori/cyberpunk2077:dev` without an installer or installed game.
It uses WineHQ 11.23, DXVK 2.6.2 and VKD3D-Proton 3.1 on Ubuntu 26.04 amd64.
`UBUNTU_MIRROR` can select a reachable Ubuntu package mirror; `BUILD_NETWORK`
selects Docker's build network. Package signatures remain enabled.

## Prepare files separately

Obtain and prepare your own installed Windows game directory outside Git. The
repository does not download or install the game. Preserve its directory layout,
including `bin/x64/Cyberpunk2077.exe`. Place matching DXVK `dxgi.dll` and
VKD3D-Proton `d3d12.dll`/`d3d12core.dll` beside the executable. Their tested versions
are pinned in the Dockerfile; the same DLLs are also available under
`/usr/share/containerz/cyberpunk2077-dlls/` in the runtime image and can be copied
out using a temporary stopped container. Check your own installation's manifest
where available; exact game files and editions are not guaranteed.

An existing verified external `containerz` installation already includes these
DLLs. Reuse it by staging a copy; leave the original untouched. Import
`software.yaml` through the repository UI and use the module's staging helper to
transfer the prepared directory. Publication consumes staging after checking its paths.

## Launch and player data

Mount the installation read-only at `/opt/cyberpunk2077` and a player-owned
UID/GID 1000 writable volume at `/home/player/.wine-cyberpunk2077`. Documents,
settings, saves, Wine state and shader caches stay inside the player volume.
Starter preferences seed new prefixes; interrupted setup resumes without replacing
existing preferences. There is no writable overlay and no
per-user game copy. Installation-directory writes fail.
The [shared Wine preparation step](../wine-devel/README.md) registers the controller
service before the persistent server starts and enables private-device hot-plug
for virtual controllers.

Native Linux and a Vulkan GPU are required; choose NVIDIA CDI or
AMD DRM device arguments on the launch host.

The migrated runtime initialized an NFS-backed prefix, streamed its intro through
the existing browser viewer and retained settings across container recreation on
one NVIDIA host. Full gameplay, actual save/load behavior and cross-node
persistence require separate acceptance testing. Support another edition only after verifying its files and
launcher against the definition.
