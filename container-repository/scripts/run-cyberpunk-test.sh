#!/bin/bash
set -euo pipefail
if (($# < 4)); then
    echo 'Usage: run-cyberpunk-test.sh SOFTWARE_SERVER SOFTWARE_EXPORT PLAYER_SERVER PLAYER_EXPORT [docker GPU options...]' >&2
    exit 1
fi
software_server=$1 software_export=$2 player_server=$3 player_export=$4
shift 4
[[ $software_export == /* && $player_export == /* ]] || {
    echo 'Export paths must be absolute.' >&2
    exit 1
}
prefix=kumori-cyberpunk-test-$(date +%s)-$$
device_groups=()
declare -A seen_groups=()
for device in /dev/dri/card* /dev/dri/renderD*; do
    [[ -e $device ]] || continue
    device_group=$(stat -c %g -- "$device")
    if [[ -z ${seen_groups[$device_group]:-} ]]; then
        device_groups+=(--group-add "$device_group")
        seen_groups[$device_group]=1
    fi
done
cleanup() { docker volume rm "$prefix-software" "$prefix-player" >/dev/null 2>&1 || true; }
trap cleanup EXIT
docker volume create --driver local --opt type=nfs \
    --opt "o=addr=$software_server,port=${SOFTWARE_NFS_PORT:-2049},nfsvers=4.2,ro,hard" \
    --opt "device=:$software_export" "$prefix-software" >/dev/null
docker volume create --driver local --opt type=nfs \
    --opt "o=addr=$player_server,port=${PLAYER_NFS_PORT:-2049},nfsvers=4.2,rw,hard" \
    --opt "device=:$player_export" "$prefix-player" >/dev/null
docker run --rm --network host --shm-size 1g \
    "${device_groups[@]}" \
    --mount "type=volume,src=$prefix-software,dst=/opt/cyberpunk2077,readonly,volume-nocopy" \
    --mount "type=volume,src=$prefix-player,dst=/home/player/.wine-cyberpunk2077,volume-nocopy" \
    -e CONTAINERZ_AGENT_PORT="${AGENT_PORT:-8080}" \
    -e CONTAINERZ_AGENT_BIND_ADDRESS="${AGENT_BIND_ADDRESS:-127.0.0.1}" \
    -e DISPLAY_WIDTH="${DISPLAY_WIDTH:-1280}" -e DISPLAY_HEIGHT="${DISPLAY_HEIGHT:-720}" \
    -e DISPLAY_FPS="${DISPLAY_FPS:-60}" \
    "$@" kumori/cyberpunk2077:dev
