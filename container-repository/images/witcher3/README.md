# The Witcher 3 runtime

Build `kumori/base:dev`, `kumori/display:dev`, `kumori/streamer:dev` and
[`kumori/wine-devel:dev`](../wine-devel/README.md) first,
then run from the repository root:

```sh
docker build --platform linux/amd64 -t kumori/witcher3:dev container-repository/images/witcher3
```

The runtime contains WineHQ 11.23, DXVK 2.6.2 and VKD3D-Proton 3.1, without game
files or an installer. `UBUNTU_MIRROR` selects an optional Ubuntu package mirror.
Prepare an installed Windows game directory separately, keeping
`bin/x64_dx12/witcher3.exe` and compatible `dxgi.dll`, `d3d12.dll` and
`d3d12core.dll` together. Matching DLLs are available in the runtime under
`/usr/share/containerz/witcher3-dlls/`. The legacy `containerz/witcher3:dev`
image has an installed directory at `/opt/witcher3` that can be copied out;
preserve that image and its separate player volumes.

Import `software.yaml`, stage the prepared installation, publish it and activate
its version using the [repository workflow](../../README.md#add-and-publish-software).
Mount published files read-only at `/opt/witcher3` and each player's UID/GID 1000
writable volume at `/home/player/.wine-witcher3`. The launcher initializes new
Wine prefixes and keeps Documents, saves, settings and caches in that volume.
Interrupted prefix setup resumes without replacing existing player data.
The shared Wine preparation step registers the controller service before the
persistent server starts and enables private-device hot-plug for virtual controllers.

The prepared legacy installation uses the DirectX 12 executable, English audio
and approximately 60 GiB of storage. Its intro/menu and profile persistence were
previously checked on NVIDIA; gameplay, AMD and cross-node saves need separate
acceptance. Publishing its files does not establish gameplay compatibility.
