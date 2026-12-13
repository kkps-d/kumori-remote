#!/bin/bash
set -euo pipefail
module_dir=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/.." && pwd)
repo_dir=$(cd -- "$module_dir/.." && pwd)
options=(--platform linux/amd64 --progress plain --network "${BUILD_NETWORK:-default}")
docker build "${options[@]}" -t kumori/base:dev "$module_dir/images/base"
docker build "${options[@]}" -t kumori/display:dev "$module_dir/images/display"
docker build "${options[@]}" --build-context "streamer=$repo_dir/streamer-agent" \
    -t kumori/streamer:dev "$module_dir/images/streamer"
game_options=()
if [[ -n ${UBUNTU_MIRROR:-} ]]; then game_options+=(--build-arg "UBUNTU_MIRROR=$UBUNTU_MIRROR"); fi
docker build "${options[@]}" "${game_options[@]}" \
    -t kumori/cyberpunk2077:dev "$module_dir/images/cyberpunk2077"
docker build "${options[@]}" -t kumori/holocure:dev "$module_dir/images/holocure"
docker build "${options[@]}" "${game_options[@]}" \
    -t kumori/witcher3:dev "$module_dir/images/witcher3"
docker build "${options[@]}" "${game_options[@]}" \
    -t kumori/minecraft:dev "$module_dir/images/minecraft"
docker build "${options[@]}" -t kumori/wc3:dev "$module_dir/images/wc3"
docker build "${options[@]}" -t kumori/openarena:dev "$module_dir/images/openarena"
