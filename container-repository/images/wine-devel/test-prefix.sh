#!/bin/bash
# Run as player inside a Wine-devel runtime, without a display or game assets.
set -euo pipefail
temporary=$(mktemp -d)
cleanup() {
    wineserver -k || true
    wineserver -w || true
    rm -rf -- "$temporary"
}
trap cleanup EXIT
export WINEPREFIX=$temporary/prefix
export WINEDLLOVERRIDES='mscoree,mshtml='
export KUMORI_VIRTUAL_GAMEPAD=1
mkdir -p "$WINEPREFIX"

start_persistent_server() {
    wineserver --foreground --persistent &
    server_pid=$!
    local deadline=$((SECONDS + 3))
    until timeout 0.3s wineserver --kill=0; do
        kill -0 "$server_pid"
        if ((SECONDS >= deadline)); then
            echo 'test-prefix: timed out waiting for the Wine server' >&2
            return 1
        fi
        sleep 0.1
    done
    kill -0 "$server_pid"
}

assert_controller_service() {
    local expected_discovery=${1:-1}
    start_persistent_server
    wine sc query winebus >"$temporary/service"
    grep -Eq 'STATE.*4.*RUNNING' "$temporary/service"
    wine reg query 'HKLM\System\CurrentControlSet\Services\WineBus' \
        /v DisableUdevd >"$temporary/discovery"
    grep -Eq "DisableUdevd.*REG_DWORD.*0x$expected_discovery" "$temporary/discovery"
    wineserver -k
    wait "$server_pid"
}

prepare-wine-prefix
assert_controller_service

documents=$WINEPREFIX/drive_c/users/player/Documents
if [[ -L $documents ]]; then rm -- "$documents"; fi
mkdir -p "$documents"
printf 'preserve the existing save\n' >"$documents/acceptance.sav"
prepare-wine-prefix
assert_controller_service
grep -qx 'preserve the existing save' "$documents/acceptance.sav"

KUMORI_VIRTUAL_GAMEPAD=0 prepare-wine-prefix
assert_controller_service 0
grep -qx 'preserve the existing save' "$documents/acceptance.sav"

# Reproduce the old ordering, then prove the launcher bootstrap repairs it.
export WINEPREFIX=$temporary/interrupted-prefix
mkdir -p "$WINEPREFIX"
start_persistent_server
wineboot -u || true
WINEDEBUG=+err wine sc query winebus >"$temporary/broken-service" 2>&1 || true
grep -q '1060' "$temporary/broken-service"
wineserver -k
wait "$server_pid"
prepare-wine-prefix
assert_controller_service

echo 'Fresh prefix, existing saves, broken-prefix repair and discovery opt-in/opt-out passed'
