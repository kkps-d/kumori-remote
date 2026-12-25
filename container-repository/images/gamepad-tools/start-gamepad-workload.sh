#!/bin/bash
set -euo pipefail

# Compatibility launcher for the standalone hot-swap fixture.
export KUMORI_VIRTUAL_GAMEPAD=1
export VIRTUAL_GAMEPAD_PROFILE="${VIRTUAL_GAMEPAD_PROFILE:-none}"
exec /usr/local/bin/entrypoint.sh "$@"
