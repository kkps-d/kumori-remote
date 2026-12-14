#!/bin/bash
set -euo pipefail

log() { echo "start-wc3: $*" >&2; }
fail() {
    log "$*"
    exit 1
}

[[ $(id -u) == 1000 ]] || fail 'expected to run as UID 1000'
[[ -d $WINEPREFIX && -w $WINEPREFIX ]] || fail "$WINEPREFIX must be a writable directory"
for file in war3.exe game.dll war3.mpq War3x.mpq War3Patch.mpq; do
    [[ -r /opt/wc3/$file ]] || fail "mount the full extracted Warcraft III directory at /opt/wc3 (missing $file)"
done

# Recover Wine initialization interrupted by a stopped container, keeping saves.
if [[ -d $WINEPREFIX/drive_c && ! -s $WINEPREFIX/drive_c/windows/system32/kernel32.dll ]]; then
    backup=$(mktemp -d "$WINEPREFIX/.incomplete-prefix.XXXXXX")
    for entry in dosdevices drive_c system.reg user.reg userdef.reg .update-timestamp; do
        path=$WINEPREFIX/$entry
        if [[ -e $path || -L $path ]]; then mv -- "$path" "$backup/"; fi
    done
    log "Saved the incomplete Wine prefix in $backup. Wine will initialize a new prefix."
fi

# Keep writable directories beside shared files for classic saves, replays and maps.
# Refuse legacy copies so a stale player installation cannot hide a new publication.
link_assets() {
    local source_directory=$1 player_directory=$2 asset asset_name player_asset
    install -d -m 0700 "$player_directory"
    for asset in "$source_directory"/*; do
        asset_name=${asset##*/}
        player_asset=$player_directory/$asset_name
        [[ $asset_name != .kumori-installation.json ]] || continue
        if [[ -d $asset ]]; then
            [[ ! -L $player_asset ]] || fail "expected a writable player directory: $player_asset"
            link_assets "$asset" "$player_asset"
        else
            if [[ -e $player_asset && ! -L $player_asset ]]; then
                fail "remove the legacy copied asset before launching: $player_asset (keep player saves)"
            fi
            ln -sfn -- "$asset" "$player_asset"
        fi
    done
}

game_dir=$WINEPREFIX/game
shopt -s nullglob dotglob
link_assets /opt/wc3 "$game_dir"
shopt -u nullglob dotglob
for directory in save replay Screenshots Errors Logs Maps/Download; do
    install -d -m 0700 "$game_dir/$directory"
done
mkdir -p "$XDG_CACHE_HOME" "$__GL_SHADER_DISK_CACHE_PATH"

# The module and its settings belong to the player, beside the linked game files.
# Keep the legacy filenames so existing Warkey bindings continue to load.
inventory_ui=$game_dir/UI/FrameDef
inventory_skin=$game_dir/containerz-warkey-skin
case ${WC3_WARKEY:-1} in
0)
    rm -f -- "$game_dir/containerz-warkey.mix"
    for file in FrameDef.toc containerz-warkey-strings.fdf; do
        if [[ -L $inventory_ui/$file && $(readlink -- "$inventory_ui/$file") == "$inventory_skin/$file" ]]; then
            rm -f -- "$inventory_ui/$file"
        fi
    done
    ;;
1)
    expected=6d21bd9a0f9fbc8446f455c9e89ac994fed68174426fe608fcb9baefd4dec53c
    actual=$(sha256sum "$game_dir/game.dll")
    if [[ ${actual%% *} != "$expected" ]]; then
        rm -f -- "$game_dir/containerz-warkey.mix"
        fail 'Warkey requires the verified Game.dll 1.26.0.6401; set WC3_WARKEY=0 for other binaries'
    fi
    /usr/local/lib/wc3/prepare-skin /opt/wc3 "$game_dir/containerz-warkey-skin"
    rm -f -- "$game_dir/containerz-warkey.mix"
    install -m 0644 /usr/local/lib/wc3/containerz-warkey.mix "$game_dir/containerz-warkey.mix"
    if [[ -e $inventory_ui/FrameDef.toc && ! -L $inventory_ui/FrameDef.toc ]] ||
        [[ -e $inventory_ui/containerz-warkey-strings.fdf && ! -L $inventory_ui/containerz-warkey-strings.fdf ]]; then
        log 'Keeping the existing player UI text override'
    else
        install -d -m 0700 "$inventory_ui"
        for file in FrameDef.toc containerz-warkey-strings.fdf; do
            ln -sfn -- "$inventory_skin/$file" "$inventory_ui/$file"
        done
    fi
    ;;
*) fail 'WC3_WARKEY must be 0 or 1' ;;
esac

wine_server=/usr/lib/x86_64-linux-gnu/wine/wineserver
server_pid=
streamer_pid=
stopping=0

signal_streamer() {
    if [[ -n $streamer_pid ]]; then kill -TERM "$streamer_pid" 2>/dev/null || true; fi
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

# Keep Wine's server outside gamescope's process reaper, as in HoloCure.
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
    [[ -n ${DISPLAY:-} ]] || { echo "start-wc3: gamescope did not provide an XWayland display" >&2; exit 1; }
    cd "$1"
    shift
    wine --version
    # The classic intro movie hangs in this Wine runtime; skip it on every launch.
    key="HKCU\Software\Blizzard Entertainment\Warcraft III"
    if [[ ${WC3_WARKEY:-1} == 1 ]]; then
        wine reg add "$key" /v "Allow Local Files" /t REG_DWORD /d 1 /f
    fi
    wine reg add "$key\Misc" /v seenintromovie /t REG_DWORD /d 1 /f
    # Match gamescope so absolute browser clicks land on the game cursor.
    wine reg add "$key\Video" /v reswidth /t REG_DWORD /d "$DISPLAY_WIDTH" /f
    wine reg add "$key\Video" /v resheight /t REG_DWORD /d "$DISPLAY_HEIGHT" /f
    wine reg add "$key\Video" /v colordepth /t REG_DWORD /d 32 /f
    exec wine ./war3.exe -opengl "$@"
' bash "$game_dir" "$@" &
streamer_pid=$!

status=0
if ((!stopping)); then wait "$streamer_pid" || status=$?; fi
if ((stopping)); then exit 0; fi
streamer_pid=
exit "$status"
