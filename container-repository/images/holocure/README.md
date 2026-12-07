# HoloCure runtime

The standalone Windows build runs through WineD3D under gamescope. The runtime
image contains no game payload. Supply the full installation separately and mount
it read-only at `/opt/holocure`. Player UID/GID 1000 writes Wine state, caches,
settings and saves into `/home/player/.wine-holocure`.

## Build and prepare

Build the shared base, display and streamer images first. From the repository root:

```sh
docker build --platform linux/amd64 -t kumori/holocure:dev container-repository/images/holocure
```

Use your own standalone installation, keeping `HoloCure.exe`, `data.win`, both
`audiogroup*.dat` files, the mouse-lock DLL and supporting files together. The tested standalone installation has a changelog dated May 7, 2025.
Review the preparation steps and test other builds before publishing them.
The [official game page](https://store.steampowered.com/app/2420510) supplies game
information and the catalog artwork; game files are acquired out of band.

Keep generated player files such as `save_n.dat`, `settings.json`, `version.ini` and `Firebase.data`
out of shared software storage. Import `software.yaml` in the repository UI and
stage the clean installed directory using the [module staging workflow](../../README.md#add-and-publish-software).
The original source directory is preserved; publication consumes staging.

## Launch and save layout

Mount the published installation read-only at `/opt/holocure` and a separate
writable player volume at `/home/player/.wine-holocure`. The launcher creates
symlinks to the shared assets inside the player's `game/` launch directory. The
game sees its assets beside the executable while new saves/settings remain normal
writable files there. No installation copy or OverlayFS is used.

A legacy profile containing regular copies of game assets is rejected rather
than overwritten. Back it up, preserve its generated saves/settings, and remove
only the old copied asset files before using this runtime. Existing `containerz`
player volumes are not migrated automatically.

Use native Linux with Vulkan/OpenGL GPU access and the appropriate DRM groups.
Start with 1280×720 at 60 Hz, `CONTAINERZ_AGENT_PORT=8080` and a direct signaling
bind address appropriate to the trusted LAN. NVIDIA CDI and AMD DRM selection
remain launch-time choices. `CONTAINERZ_STREAM_CURSOR=game-drawn` preserves the
game's own mouse cursor. Use WASD to move; left-click toggles mouse aiming in a
stage. Enable Relative mouse mode in the viewer for mouse aiming.

CPU/RAM/VRAM estimates remain unmeasured; zero values in the definition express
that rather than a resource guarantee. The installation estimate covers shared
game files, excluding the Wine prefix and runtime image.

The migrated image passed NVIDIA first-run menu streaming and keyboard input
with the installation mounted from the repository's read-only NFS export.
Generated saves/settings remained regular player files, and settings
survived container recreation. Full gameplay, save/load progression, AMD and
cross-node player storage remain unverified for this migration.
