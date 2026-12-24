#!/bin/bash
set -euo pipefail

# The game runs as player. Keep the device creation handles accessible only
# to the root controller service, even on hosts with permissive udev rules.
chmod 0700 /dev/kumori-gamepad
install -d -m 0755 /dev/input
ln -s /dev/kumori-gamepad/uinput /dev/uinput
ln -s /dev/kumori-gamepad/uhid /dev/uhid

VIRTUAL_GAMEPAD_PUBLISH_DEVICES=1 virtual-gamepad "${VIRTUAL_GAMEPAD_PROFILE:-none}" &
controller=$!
trap 'kill "$controller" "$workload" 2>/dev/null || true; wait || true' EXIT
trap 'exit 143' TERM
trap 'exit 130' INT

# Enumerate hidraw from this workload's /dev and rescan it on hotplug.
export KUMORI_GAMEPAD_PORT="${VIRTUAL_GAMEPAD_PORT:-8081}"
export SDL_HIDAPI_UDEV=0
export SDL_JOYSTICK_DISABLE_UDEV=1
/usr/local/bin/entrypoint.sh "$@" &
workload=$!
wait -n "$controller" "$workload"
