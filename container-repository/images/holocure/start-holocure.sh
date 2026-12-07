#!/bin/bash
set -euo pipefail

log() { echo "start-holocure: $*" >&2; }
fail() {
    log "$*"
    exit 1
}

[[ $(id -u) == 1000 ]] || fail 'expected to run as UID 1000'
[[ -d $WINEPREFIX && -w $WINEPREFIX ]] || fail "$WINEPREFIX must be a writable directory"
[[ -r /opt/holocure/HoloCure.exe && -r /opt/holocure/data.win ]] ||
    fail 'mount the full extracted game directory at /opt/holocure'

# Wine cannot resume an interrupted initialization if the prefix lacks kernel32.dll.
if [[ -d $WINEPREFIX/drive_c && ! -s $WINEPREFIX/drive_c/windows/system32/kernel32.dll ]]; then
    backup=$(mktemp -d "$WINEPREFIX/.incomplete-prefix.XXXXXX")
    for entry in dosdevices drive_c system.reg user.reg userdef.reg .update-timestamp; do
        path=$WINEPREFIX/$entry
        if [[ -e $path || -L $path ]]; then mv -- "$path" "$backup/"; fi
    done
    log "Saved the incomplete Wine prefix in $backup. Wine will initialize a new prefix."
fi

# This build saves beside the executable. Link shared assets into a writable launch directory.
game_dir=$WINEPREFIX/game
install -d -m 0700 "$game_dir"
mkdir -p "$XDG_CACHE_HOME" "$__GL_SHADER_DISK_CACHE_PATH"
shopt -s nullglob dotglob
for asset in /opt/holocure/*; do
    asset_name=${asset##*/}
    [[ $asset_name != .kumori-installation.json ]] || continue
    player_asset=$game_dir/$asset_name
    if [[ -e $player_asset && ! -L $player_asset ]]; then
        fail "remove the legacy copied asset before launching: $player_asset (keep player saves)"
    fi
    ln -sfn -- "$asset" "$player_asset"
done
shopt -u nullglob dotglob

wine_server=/usr/lib/x86_64-linux-gnu/wine/wineserver
server_pid=
streamer_pid=
stopping=0

signal_streamer() {
    if [[ -n $streamer_pid ]]; then
        kill -TERM "$streamer_pid" 2>/dev/null || true
    fi
}

request_stop() {
    stopping=1
    signal_streamer
}

cleanup() {
    trap '' INT TERM
    if [[ -n $streamer_pid ]]; then
        signal_streamer
        wait "$streamer_pid" || true
    fi
    if [[ -n $server_pid ]]; then
        kill -TERM "$server_pid" 2>/dev/null || true
        wait "$server_pid" || true
        log 'Wine server stopped'
    fi
}

trap cleanup EXIT
trap request_stop INT TERM

# Keep the server alive outside gamescope's reaper until Wine's clients exit.
"$wine_server" --foreground --persistent &
server_pid=$!
deadline=$((SECONDS + 3))
until timeout 0.3s "$wine_server" --kill=0; do
    if ((stopping)); then exit 0; fi
    kill -0 "$server_pid" 2>/dev/null || fail 'Wine server exited before becoming ready'
    if ((SECONDS >= deadline)); then fail 'timed out waiting for the Wine server'; fi
    sleep 0.1
done
if ((stopping)); then exit 0; fi
kill -0 "$server_pid" 2>/dev/null || fail 'Wine server exited before launching the game'
log 'Wine server ready'

start-streamer bash -ec '
    [[ -n ${DISPLAY:-} ]] || { echo "start-holocure: gamescope did not provide an XWayland display" >&2; exit 1; }
    cd "$1"
    wine --version
    glxinfo -B
    exec wine ./HoloCure.exe
' bash "$game_dir" &
streamer_pid=$!

status=0
if ((!stopping)); then wait "$streamer_pid" || status=$?; fi
if ((stopping)); then exit 0; fi

streamer_pid=
exit "$status"
