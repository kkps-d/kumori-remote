#!/bin/bash
set -euo pipefail
name=${1:?Usage: staging NAME < installation.tar}
[[ $name =~ ^[a-zA-Z0-9][a-zA-Z0-9._-]{0,79}$ && $name != . && $name != .. ]] || {
    echo 'Choose a staging name using letters, numbers, periods, underscores or hyphens.' >&2
    exit 1
}
destination=/data/staging/$name
[[ ! -e $destination ]] || {
    echo 'That staging directory already exists.' >&2
    exit 1
}
temporary=$(mktemp -d /data/staging/.upload-XXXXXXXX)
trap 'rm -rf -- "$temporary"' EXIT
# Extract as the service user; publication independently validates links and paths.
tar --extract --file=- --directory="$temporary" --no-same-owner --no-same-permissions
mv -- "$temporary" "$destination"
trap - EXIT
echo "Staged $name. Publish it in the repository web UI."
