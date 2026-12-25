#!/bin/bash
set -euo pipefail
module_dir=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/.." && pwd)
repo_dir=$(cd -- "$module_dir/.." && pwd)
# Docker login uses an operator-owned DOCKER_CONFIG, never credentials in this script.
: "${REGISTRY_HOST:?Set the trusted registry host:port}"
: "${PUBLISH_TAG:?Set a unique release tag}"
output=${DIGEST_MAPPING:-runtime-digests.json}
if [[ -e $output ]]; then
    echo "Refusing to overwrite digest mapping: $output" >&2
    exit 1
fi
options=(--platform linux/amd64 --progress plain --network "${BUILD_NETWORK:-default}")
docker build "${options[@]}" -t kumori/base:dev "$module_dir/images/base"
docker build "${options[@]}" -t kumori/display:dev "$module_dir/images/display"
docker build "${options[@]}" --build-context "streamer=$repo_dir/streamer-agent" \
    --build-context "virtual-gamepad=$repo_dir/virtual-gamepad" \
    -t kumori/streamer:dev "$module_dir/images/streamer"
game_options=()
if [[ -n ${UBUNTU_MIRROR:-} ]]; then game_options+=(--build-arg "UBUNTU_MIRROR=$UBUNTU_MIRROR"); fi
docker build "${options[@]}" "${game_options[@]}" \
    -t kumori/wine-devel:dev "$module_dir/images/wine-devel"
docker build "${options[@]}" "${game_options[@]}" \
    -t kumori/cyberpunk2077:dev "$module_dir/images/cyberpunk2077"
docker build "${options[@]}" -t kumori/holocure:dev "$module_dir/images/holocure"
docker build "${options[@]}" "${game_options[@]}" \
    -t kumori/witcher3:dev "$module_dir/images/witcher3"
docker build "${options[@]}" "${game_options[@]}" \
    -t kumori/minecraft:dev "$module_dir/images/minecraft"
docker build "${options[@]}" -t kumori/wc3:dev "$module_dir/images/wc3"
docker build "${options[@]}" -t kumori/openarena:dev "$module_dir/images/openarena"

mapping=$(mktemp)
trap 'rm -f "$mapping"' EXIT
for game in cyberpunk2077 holocure witcher3 minecraft wc3 openarena; do
    reference="$REGISTRY_HOST/kumori/$game:$PUBLISH_TAG"
    docker tag "kumori/$game:dev" "$reference"
    docker push "$reference"
    digest=$(docker image inspect --format '{{range .RepoDigests}}{{println .}}{{end}}' "$reference" | awk -v prefix="$REGISTRY_HOST/kumori/$game@sha256:" 'index($0,prefix)==1 {print}')
    if [[ ! $digest =~ ^[^[:space:]]+@sha256:[a-f0-9]{64}$ ]]; then
        echo "Missing or ambiguous digest for $game" >&2
        exit 1
    fi
    printf '%s\t%s\n' "$game" "$digest" >>"$mapping"
done
python3 - "$mapping" "$output" <<'PYTHON'
import json, sys
from pathlib import Path
values = dict(line.strip().split("\t") for line in Path(sys.argv[1]).read_text().splitlines())
with open(sys.argv[2], "x") as output:
    json.dump(values, output, indent=2)
    output.write("\n")
PYTHON
