#!/bin/bash
set -euo pipefail

log() { echo "start-cyberpunk2077: $*" >&2; }
fail() {
    log "$*"
    exit 1
}

[[ $(id -u) == 1000 ]] || fail 'expected to run as UID 1000'
[[ -d $WINEPREFIX && -w $WINEPREFIX ]] || fail "$WINEPREFIX must be a writable directory"
[[ -s /opt/cyberpunk2077/bin/x64/Cyberpunk2077.exe ]] || fail 'the read-only game installation is missing or unavailable'

mkdir -p "$VKD3D_SHADER_CACHE_PATH" "$XDG_CACHE_HOME" "$__GL_SHADER_DISK_CACHE_PATH"

wine_server=/opt/wine-devel/bin/wineserver
server_pid=
bootstrap_pid=
streamer_pid=
stopping=0
signal_streamer() {
    if [[ -n $streamer_pid ]]; then kill -TERM "$streamer_pid" 2>/dev/null || true; fi
}
request_stop() {
    stopping=1
    signal_streamer
    if [[ -n $bootstrap_pid ]]; then kill -TERM "$bootstrap_pid" 2>/dev/null || true; fi
}
cleanup() {
    trap '' INT TERM
    if [[ -n $bootstrap_pid ]]; then
        kill -TERM "$bootstrap_pid" 2>/dev/null || true
        wait "$bootstrap_pid" || true
    fi
    if [[ -n $streamer_pid ]]; then
        signal_streamer
        wait "$streamer_pid" || true
    fi
    if [[ -n $server_pid ]]; then
        kill -TERM "$server_pid" 2>/dev/null || true
        wait "$server_pid" || true
    fi
}
trap cleanup EXIT
trap request_stop INT TERM

initialization_marker=$WINEPREFIX/.kumori-prefix-initializing
if [[ ! -s $WINEPREFIX/system.reg ]]; then touch "$initialization_marker"; fi
if ((stopping)); then exit 0; fi
prepare-wine-prefix &
bootstrap_pid=$!
status=0
if ((!stopping)); then wait "$bootstrap_pid" || status=$?; fi
if ((stopping)); then exit 0; fi
bootstrap_pid=
if ((status != 0)); then fail "Wine prefix preparation failed (status $status)"; fi

# Keep Wine outside gamescope's process reaper so shutdown can finish cleanly.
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

start-streamer bash -ec '
    [[ -n ${DISPLAY:-} ]] || { echo "start-cyberpunk2077: gamescope did not provide an XWayland display" >&2; exit 1; }
    initialization_marker=$WINEPREFIX/.kumori-prefix-initializing
    if [[ ! -s $WINEPREFIX/system.reg || -f $initialization_marker ]]; then
        # Registry files can appear before wineboot finishes. Resume interrupted setup.
        touch "$initialization_marker"
        # Wine normally links Documents outside the prefix. Keep saves in the volume.
        documents=$WINEPREFIX/drive_c/users/player/Documents
        if [[ -L $documents ]]; then rm -- "$documents"; fi
        mkdir -p "$documents"
        wine reg add "HKCU\Software\Microsoft\Windows\CurrentVersion\Explorer\User Shell Folders" \
            /v Personal /t REG_EXPAND_SZ /d "C:\users\player\Documents" /f
        # Seed only a new player prefix; existing profiles and saves stay intact.
        cp -an /usr/share/containerz/cyberpunk2077-profile/. "$WINEPREFIX/drive_c/users/player/"
        rm -- "$initialization_marker"
    fi
    cd /opt/cyberpunk2077/bin/x64
    exec wine ./Cyberpunk2077.exe "$@"
' bash "$@" &
streamer_pid=$!
status=0
if ((!stopping)); then wait "$streamer_pid" || status=$?; fi
if ((stopping)); then exit 0; fi
streamer_pid=
exit "$status"
