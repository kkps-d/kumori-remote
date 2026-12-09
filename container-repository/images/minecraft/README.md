# Minecraft Java Edition

Vanilla Minecraft uses a prepared read-only installation at `/opt/minecraft` and
a separate writable player mount at `/home/player/.minecraft`. Client JARs,
libraries, assets, version metadata and Mojang's matching Linux Java runtime stay
shared. Worlds, options, screenshots, resource packs, logs and caches belong to
the player. Native libraries and Java temporary files use the container's local
session directory. Launches do not install, update or copy software files.

The launcher uses offline profiles, as in the Containerz runtime. It does not
provide Microsoft sign-in or authenticated multiplayer. Modded installations are
outside this runtime's scope.

## Build and prepare

Build `kumori/base:dev`, `kumori/display:dev` and `kumori/streamer:dev` first.
From the repository root:

```sh
docker build --platform linux/amd64 -t kumori/minecraft:dev container-repository/images/minecraft
mkdir -p .local/minecraft-1.21.11
docker run --rm \
  --mount "type=bind,src=$PWD/.local/minecraft-1.21.11,dst=/prepare" \
  kumori/minecraft:dev minecraft-runtime prepare 1.21.11 /prepare
```

Preparation requires internet access and a destination writable by UID/GID 1000.
It downloads an official vanilla release and its dependencies, verifies required
files and writes `kumori-minecraft.json` only on success. An interrupted download
can be retried in the same directory. A completed installation is never updated
in place; prepare a new directory for another release or refreshed Java runtime.
Never prepare against a published installation.

Stage `.local/minecraft-1.21.11` with the repository staging helper and import
[software.yaml](software.yaml), then publish and activate it. For a different
release, change the preparation version and the definition's `software_version`.
The repository service itself does not download Minecraft.

## Run

Mount the software read-only at `/opt/minecraft` and a player-owned UID/GID 1000
writable directory at `/home/player/.minecraft`. Managed launches use the
repository and plexus shares with `volume-nocopy`, like the other runtimes.
For a standalone NVIDIA run from the repository root:

```sh
mkdir -p .local/minecraft-player
docker run --rm --device nvidia.com/gpu=all \
  -p 127.0.0.1:8080:8080 \
  -e CONTAINERZ_AGENT_PORT=8080 -e CONTAINERZ_AGENT_BIND_ADDRESS=0.0.0.0 \
  -e MINECRAFT_OFFLINE_NAME=Player \
  --mount "type=bind,src=$PWD/.local/minecraft-1.21.11,dst=/opt/minecraft,readonly" \
  --mount "type=bind,src=$PWD/.local/minecraft-player,dst=/home/player/.minecraft" \
  kumori/minecraft:dev
```

For AMD, supply the GPU's DRM devices and supplementary device groups instead of
the NVIDIA option. Connect the existing browser viewer to the direct agent port.

Set `MINECRAFT_OFFLINE_NAME` before the first launch to choose a name of 3–16 ASCII
letters, digits or underscores. The default is `Player`. The player mount retains
that name in `.kumori-offline-name`; later launches preserve it and its offline
UUID even if the environment changes. Use distinct names for LAN players.

`MINECRAFT_MAX_HEAP_MIB` sets the maximum Java heap (default 2048, minimum 512).
`DISPLAY_WIDTH`, `DISPLAY_HEIGHT` and `DISPLAY_FPS` control the launch resolution
and frame limit. The launcher reapplies fullscreen and VSync on each launch and
preserves other existing options.

Save and quit worlds before stopping the container or moving the player mount
between nodes. Do not run two sessions on the same player directory or downgrade
a world to an older Minecraft release.

To migrate a Containerz player, stop its session and copy the managed instance's
`.minecraft/` contents into the new player directory. Copy its sibling
`.containerz-offline-name` to `.kumori-offline-name` to retain the identity. Keep
ownership at UID/GID 1000. Prepare shared software separately; PineconeMC's cache
and instance metadata are not the installation format used here.

## Verify

The storage and failure tests run with networking disabled and the real pinned
command generator:

```sh
docker run --rm --network none \
  --mount "type=bind,src=$PWD/container-repository/images/minecraft,dst=/tests,readonly" \
  kumori/minecraft:dev /opt/minecraft-launcher/bin/python \
  -m unittest discover -s /tests -p 'test_*.py' -v
```

NFS-backed world save/load and sequential sessions on two launch nodes remain
part of the repository's storage acceptance.
