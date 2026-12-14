# Warkey inventory hotkeys

Experimental client module for Warcraft III 1.26.0.6401 under Wine with
`-opengl`. The WC3 runtime builds and loads it by default. Set `WC3_WARKEY=0`
to remove the module at startup without deleting bindings or saves.

## Controls and storage

Press **F8** to open the panel. Select an inventory slot and press its new key,
optionally with Ctrl, Alt or Shift. Slots follow Num7/8, Num4/5, Num1/2.
Backspace clears a selected binding; Esc cancels capture. Duplicates and reserved
keys are rejected. Click **Save**, then **Enable**. F8, Esc or **Close** closes
the panel. Remapping starts disabled every session and disables on game focus loss.
Original numpad keys remain available. The native Inventory label includes
**(F8)** as a reminder.

Bindings and diagnostics are `$WINEPREFIX/game/containerz-warkey.ini` and
`containerz-warkey.log`. These legacy names preserve existing settings. The
launcher installs only the module into the writable player directory. It caches
nine menu textures and the font from the read-only mounted game archives in
`containerz-warkey-skin/`; no Blizzard assets are baked into the image. Metadata
and extractor changes invalidate that cache. Delete the cache while stopped to
force extraction. Extraction failure stops startup with an error.

The same cache derives a native UI manifest and string table from the mounted
archives. Player-local links under `game/UI/FrameDef/` change only the Inventory
caption; the launcher enables Wine's per-player **Allow Local Files** setting.
Opting out removes only those managed links. Existing regular player UI override
files are preserved, so a custom manifest takes precedence over the hint.

## Compatibility

The launcher checks Game.dll SHA-256
`6d21bd9a0f9fbc8446f455c9e89ac994fed68174426fe608fcb9baefd4dec53c`.
Other binaries require `WC3_WARKEY=0`. The module uses Miles `.mix` discovery,
hooks Game.dll's OpenGL swap import and subclasses its window. The panel is an
OpenGL overlay. It does not patch executables, maps or simulation data on disk.

Bindings send normal numpad messages without repeats or item automation.
Remapping requires focused gameplay, closed chat and no focused game UI frame;
failed state reads suspend remapping. An extra Shift preserves queued orders
unless an exact Shift binding exists, in which case that binding takes priority.
Browser/OS-reserved chords work only when delivered to the viewer. Multiplayer
compatibility, map transitions and sound-provider changes remain unverified.

## Developer checks

The normal build compiles the module with warnings as errors. The `test` target
also contains `/tests/settings-test.exe`; run it as the player under Wine with a
private prefix. It checks corrupt/unknown settings, duplicates, failed saves and
reload. [Launcher checks](../README.md) cover the shared installation, module
opt-out, persistent bindings and cached skin across restarts.

`tests/make-inventory-map.py` generates private `instant`, `targeted` and
`advanced` item fixtures from an owned `Maps/(2)BootyBay.w3m` (see `--help`).
Launch a generated map with `-loadfile 'Maps\warkey-test.w3m'`. Do not distribute
fixtures containing owned map assets. An emitted `slot=N` log proves routing;
verify actual item use in gameplay. `tests/key-state.c` is a read-only held-key
probe for browser disconnect/focus checks.

## Provenance

Ported from the local Containerz prototype, retaining its existing settings and
skin formats. Candidate read-only state offsets came from legacy extension
research; they must not be reused for different game binaries:

- [CGameUI / CChatEditBar layout](https://github.com/Vordikk/WarcraftIII_DLL_126-LoD/blob/no_dream_ui/DotAAllstarsHelperFinal/GameStructs.h)
- [UI root, frame focus and gameplay gate](https://github.com/Vordikk/WarcraftIII_DLL_126-LoD/blob/no_dream_ui/DotAAllstarsHelperFinal/DotaAllstarsHelper.cpp)
- [Miles lifecycle precedent](https://github.com/Hr0ffT/W3TrueWidescreen/blob/main/src/W3TrueWidescreen.c)
