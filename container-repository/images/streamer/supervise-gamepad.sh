#!/bin/bash
set -euo pipefail

controller=
workload=
cleanup() {
    trap '' INT TERM
    # Let the game flush saves before destroying its controller.
    if [[ -n $workload ]]; then
        kill -TERM "$workload" 2>/dev/null || true
        wait "$workload" 2>/dev/null || true
        kill -TERM -- "-$workload" 2>/dev/null || true
    fi
    if [[ -n $controller ]]; then
        kill -TERM -- "-$controller" 2>/dev/null || true
        wait "$controller" 2>/dev/null || true
    fi
}
trap cleanup EXIT
trap 'exit 143' TERM
trap 'exit 130' INT

if ! command -v virtual-gamepad >/dev/null; then
    echo "virtual-gamepad: service is not installed in this image" >&2
    exit 1
fi
for device in uinput uhid; do
    if [[ ! -c /dev/kumori-gamepad/$device ]]; then
        echo "virtual-gamepad: missing character device $device" >&2
        exit 1
    fi
done
chmod 0700 /dev/kumori-gamepad
install -d -m 0755 /dev/input
ln -sfn /dev/kumori-gamepad/uinput /dev/uinput
ln -sfn /dev/kumori-gamepad/uhid /dev/uhid

export KUMORI_GAMEPAD_PORT="${VIRTUAL_GAMEPAD_PORT:-8081}"
export SDL_HIDAPI_UDEV=0
export SDL_JOYSTICK_DISABLE_UDEV=1
VIRTUAL_GAMEPAD_PUBLISH_DEVICES=1 setsid virtual-gamepad "${VIRTUAL_GAMEPAD_PROFILE:-xbox360}" &
controller=$!

# The listener can bind before the initial device nodes have been published.
ready=0
for ((attempt = 0; attempt < 50; attempt++)); do
    if ! kill -0 "$controller" 2>/dev/null; then
        break
    fi
    if curl --noproxy '*' -fsS --max-time 0.2 "http://127.0.0.1:$KUMORI_GAMEPAD_PORT/device" >/dev/null 2>&1; then
        ready=1
        break
    fi
    sleep 0.1
done
if [[ $ready != 1 ]]; then
    echo "virtual-gamepad: controller failed to become ready" >&2
    exit 1
fi

setsid "$@" &
workload=$!
status=0
finished=
wait -n -p finished "$controller" "$workload" || status=$?
if [[ $finished == "$controller" ]]; then
    echo "virtual-gamepad: controller exited unexpectedly (status $status)" >&2
    exit 1
fi
exit "$status"
