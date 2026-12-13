#!/bin/bash
set -euo pipefail

software=/opt/openarena
player_data=/home/player/.openarena
for asset in baseoa/pak0.pk3 baseoa/pak6-patch088.pk3 baseoa/cgamex86_64.so baseoa/qagamex86_64.so baseoa/uix86_64.so; do
    if [[ ! -r "$software/$asset" ]]; then
        echo "OpenArena: missing $software/$asset; mount the prepared 0.8.8 installation read-only at $software" >&2
        exit 1
    fi
done
if [[ ! -d "$player_data" || ! -w "$player_data" ]]; then
    echo "OpenArena: mount player data writable by UID 1000 at $player_data" >&2
    exit 1
fi
mkdir -p "$player_data/baseoa" "$XDG_CACHE_HOME"

# Match Debian's OpenArena wrapper while keeping the engine in the runtime image.
exec start-streamer /usr/lib/ioquake3/ioquake3 \
    +set com_basegame baseoa +set fs_basepath "$software" \
    +set com_homepath .openarena +set fs_homepath "$player_data" \
    +set com_legacyprotocol 71 +set com_protocol 71 \
    +set sv_master1 dpmaster.deathmask.net +set cl_motd 0 \
    +set s_useOpenAL 0 +set r_mode -2 +set r_fullscreen 1 "$@"
