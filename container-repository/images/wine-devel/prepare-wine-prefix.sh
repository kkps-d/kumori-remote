#!/bin/bash
set -euo pipefail

bootstrap_pid=
stopping=0
request_stop() {
    stopping=$1
    if [[ -n $bootstrap_pid ]]; then kill -TERM "$bootstrap_pid" 2>/dev/null || true; fi
}

cleanup() {
    trap '' INT TERM
    if [[ -n $bootstrap_pid ]]; then
        kill -TERM "$bootstrap_pid" 2>/dev/null || true
        wait "$bootstrap_pid" 2>/dev/null || true
    fi
    # Restart the driver with the configured discovery mode before the game starts.
    wineserver -k || true
    wineserver -w || true
}
trap cleanup EXIT
trap 'request_stop 143' TERM
trap 'request_stop 130' INT

# A server started directly lacks the Windows working directory needed by the
# first wineboot. Let a Wine client create/update the prefix before supervision.
if ((stopping)); then exit "$stopping"; fi
wineboot -u &
bootstrap_pid=$!
status=0
if ((!stopping)); then wait "$bootstrap_pid" || status=$?; fi
if ((stopping)); then exit "$stopping"; fi
bootstrap_pid=
trap 'exit 143' TERM
trap 'exit 130' INT
if ((stopping)); then exit "$stopping"; fi
if ((status != 0)); then exit "$status"; fi

service_status=0
service_output=$(WINEDEBUG=+err wine sc query winebus 2>&1) || service_status=$?
# POSIX truncates Windows error codes. Require Wine's full diagnostic as well.
if ((service_status == 1060 % 256)) && [[ $service_output =~ failed\ to\ open\ service\ 1060([^0-9]|$) ]]; then
    # Older interrupted prefixes can retain the root device while lacking its
    # service. wineboot skips that device on updates; reinstall its shipped INF.
    wine rundll32 setupapi,InstallHinfSection device_section 128 'C:\windows\inf\winebus.inf'
    wine sc query winebus >/dev/null
elif ((service_status != 0)); then
    echo "prepare-wine-prefix: WineBus query failed (status $service_status)" >&2
    printf '%s\n' "$service_output" >&2
    exit "$service_status"
fi

# Wine prefers native hidraw for DualSense. Watch our private /dev nodes
# instead of host udev notifications, restoring the default when opted out.
disable_udevd=0
if [[ ${KUMORI_VIRTUAL_GAMEPAD:-0} == 1 ]]; then disable_udevd=1; fi
wine reg add 'HKLM\System\CurrentControlSet\Services\WineBus' \
    /v DisableUdevd /t REG_DWORD /d "$disable_udevd" /f
