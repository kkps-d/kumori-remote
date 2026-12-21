#!/bin/bash
# Runs as root: initializes XDG_RUNTIME_DIR, then hands off to the non-root user.
set -euo pipefail

user="${CONTAINERZ_USER:-player}"
player_home="/home/${user}"

# Runtime dir may be missing if /run is a fresh tmpfs.
install -d -m 0700 -o "$user" -g "$user" "$XDG_RUNTIME_DIR"

# Preserve groups supplied by Docker for device access when switching users.
read -r -a groups <<<"$(id -G "$user")"
for group in $(id -G); do
    if [ "$group" != 0 ]; then
        groups+=("$group")
    fi
done
group_list=$(
    IFS=,
    printf '%s' "${groups[*]}"
)

exec setpriv --reuid="$user" --regid="$user" --groups="$group_list" \
    env HOME="$player_home" USER="$user" "$@"
