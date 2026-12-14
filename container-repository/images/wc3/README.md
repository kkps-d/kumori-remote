# Warcraft III runtime

Classic Warcraft III: The Frozen Throne 1.26.0.6401 uses Wine 10, OpenGL and
gamescope. Build the shared base, display and streamer images first, then run
from the repository root:

```sh
docker build --platform linux/amd64 -t kumori/wc3:dev container-repository/images/wc3
```

Prepare your own extracted installation outside Git. Keep `war3.exe`, `game.dll`,
`war3.mpq`, `War3x.mpq`, `War3Patch.mpq` and the accompanying installation files.
Exclude `save/`, `replay/`, `Screenshots/`, `Errors/`, `Logs/`, `bncache.dat`,
`bnupdate.log` and `CustomKeys.txt` so player data is never shared with others.
Preserve the original installation and existing player volumes.

Import `software.yaml`, stage the prepared directory, publish it and activate
its version through the [repository workflow](../../README.md#add-and-publish-software).
Mount the software read-only at `/opt/wc3` and each player's UID/GID 1000 writable
volume at `/home/player/.wine-wc3`, using `volume-nocopy` for NFS volumes.
The runtime contains no game installation.

The launcher creates writable directory counterparts and links individual game
files to the software mount. Saves, replays, custom maps, screenshots, hotkeys,
Wine settings and caches stay in the player volume. Shared maps remain read-only;
new downloaded maps can be written under `Maps/Download`. Updating shared game
files requires a new repository publication. Legacy player volumes containing
copied game files fail with an actionable error; migrate them manually while
preserving saves, custom maps, replays, hotkeys and Wine registry settings.

The game runs as `war3.exe -opengl` with a resolution matching gamescope. The
launcher skips the intro movie because it hangs with this Wine runtime. Use
absolute mouse input in the viewer.

Warkey loads by default for the verified 1.26.0.6401 Game.dll. Press **F8** to
open its inventory hotkey panel, select a slot, press a key combination, then
click **Save** and **Enable**. Remapping starts disabled every session and disables
on game focus loss. Set `WC3_WARKEY=0` to launch without the module.
Bindings and the generated menu skin stay in the player volume; shared game files
are unchanged. See [Warkey controls and compatibility](mod/README.md).

Run launcher storage regression checks with prepared software mounted read-only:

```sh
docker build --target test -t kumori/wc3:storage-test container-repository/images/wc3
docker run --rm \
  --mount "type=bind,src=/absolute/path/to/prepared-wc3,dst=/opt/wc3,readonly" \
  --mount "type=bind,src=$PWD/container-repository/images/wc3,dst=/tests,readonly" \
  kumori/wc3:storage-test python3 /tests/test_launcher.py
```

The checks use temporary player directories and stub only the streaming process.
Actual gameplay and save/load acceptance require a native Linux GPU session.

NVIDIA Booty Bay gameplay and in-game save/load across container recreation passed
with the shared installation, including a launch directly from the repository's
NFS export. New saves stayed in the player volume. Sequential sessions on two
launch nodes and the new runtime on AMD remain unverified.
