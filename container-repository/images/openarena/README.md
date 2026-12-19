# OpenArena runtime

OpenArena 0.8.8 runs through ioquake3 under gamescope. The runtime contains the
engine and its dependencies; game archives and native game modules are supplied
separately at read-only `/opt/openarena`. Player settings, demos, screenshots,
downloaded maps and caches stay in writable `/home/player/.openarena`.

## Build and prepare

Build `kumori/base:dev`, `kumori/display:dev` and `kumori/streamer:dev` first.
From the repository root:

```sh
docker build --platform linux/amd64 -t kumori/openarena:dev container-repository/images/openarena
docker build --platform linux/amd64 --target software -t kumori/openarena:software container-repository/images/openarena
mkdir -p .local/openarena-0.8.8
docker create --name kumori-openarena-extract --entrypoint /bin/true kumori/openarena:software
docker cp kumori-openarena-extract:/opt/openarena/. .local/openarena-0.8.8/
docker rm kumori-openarena-extract
```

The software target installs Ubuntu's OpenArena package separately, dereferences
its links into a self-contained installation and retains the package copyright
notices and GPL text under `licenses/`. It includes `baseoa/`, `missionpack/` and
the amd64 native modules matching the data files. Keep them together. Preparation
requires Ubuntu package access; launches perform no downloads or installation.

Import [software.yaml](software.yaml), stage the prepared directory, publish and
activate `0.8.8` through the [repository workflow](../../README.md#add-and-publish-software).
Do not include player data in that directory. The runtime image build does not
include the software target or its game files.

## Run

For a standalone NVIDIA session:

```sh
mkdir -p .local/openarena-player
docker run --rm --device nvidia.com/gpu=all --shm-size 512m \
  -p 127.0.0.1:8080:8080 \
  -e CONTAINERZ_AGENT_PORT=8080 -e CONTAINERZ_AGENT_BIND_ADDRESS=0.0.0.0 \
  --mount "type=bind,src=$PWD/.local/openarena-0.8.8,dst=/opt/openarena,readonly" \
  --mount "type=bind,src=$PWD/.local/openarena-player,dst=/home/player/.openarena" \
  kumori/openarena:dev
```

For AMD, supply the GPU's DRM devices and supplementary device groups instead of
the NVIDIA option. Managed sessions use read-only software NFS and separate player
storage with `volume-nocopy`. Player directories must be writable by UID/GID 1000.
Existing Containerz OpenArena volumes use the same layout; stop the old session
before reusing or copying one. Preserve all settings, demos and downloads.

Connect the browser viewer to the agent, choose relative mouse input and click
the stream to capture the mouse. Start **Single Player → Skirmish** for a bot
match. The launcher retains SDL's relative-mouse warp workaround for XWayland.
Additional ioquake3 arguments can follow `start-openarena`, for example
`start-openarena +map oa_dm1 +addbot Gargoyle 3`. Quit through the game menu to
write settings before stopping or moving player storage.

Verify map loading, movement/aiming, audio, settings and demos across container
recreation using the published read-only installation. Cross-node player
persistence and LAN lobby discovery require separate managed-node acceptance.

NVIDIA bot-match video/audio streaming, WebRTC keyboard delivery, settings persistence and
saved-demo playback across container recreation passed with the published NFS
installation. AMD remains unverified. The existing gamescope shutdown crash also
occurs after OpenArena quits normally; the container preserves the game's zero
exit status. Follow remaining acceptance in [STATUS.json](../../../STATUS.json).
