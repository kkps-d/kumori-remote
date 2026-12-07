#!/bin/bash
set -euo pipefail
module_dir=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/.." && pwd)
prefix=kumori-repository-storage-smoke-$$
compose=(docker compose -p "$prefix" -f "$module_dir/deploy/nfs/compose.test.yaml")
cleanup() {
    docker rm -f "$prefix-client" "$prefix-relaunch" >/dev/null 2>&1 || true
    docker volume rm "${prefix}-software" "${prefix}-player" >/dev/null 2>&1 || true
    "${compose[@]}" down --volumes >/dev/null
}
trap cleanup EXIT
"${compose[@]}" up -d
ready=0
for ((attempt = 0; attempt < 30; attempt++)); do
    if "${compose[@]}" logs nfs | rg -i 'ready and waiting' >/dev/null; then
        ready=1
        break
    fi
    if "${compose[@]}" logs nfs | rg 'ERROR:' >/dev/null; then break; fi
    sleep 1
done
if ((ready == 0)); then
    "${compose[@]}" logs nfs
    exit 1
fi
docker volume create --driver local --opt type=nfs \
    --opt 'o=addr=127.0.0.1,port=22049,nfsvers=4.2,ro,hard,timeo=50,retrans=2' \
    --opt device=:/software "${prefix}-software" >/dev/null
docker volume create --driver local --opt type=nfs \
    --opt 'o=addr=127.0.0.1,port=22049,nfsvers=4.2,rw,hard,timeo=50,retrans=2' \
    --opt device=:/players/test-user "${prefix}-player" >/dev/null
docker run --rm --name "$prefix-client" --user 1000:1000 \
    --mount "type=volume,src=${prefix}-software,dst=/game,readonly,volume-nocopy" \
    --mount "type=volume,src=${prefix}-player,dst=/player,volume-nocopy" \
    ubuntu:26.04 timeout 180s bash -ec '
        test -s /game/example/game
        if touch /game/write-test 2>/dev/null; then echo "Game share accepted writes" >&2; exit 1; fi
        printf "persistent save\n" > /player/save
        ln -s save /player/save-link
        flock -n /player/lock true
    '
docker run --rm --name "$prefix-relaunch" --user 1000:1000 \
    --mount "type=volume,src=${prefix}-player,dst=/player,volume-nocopy" \
    ubuntu:26.04 timeout 180s bash -ec 'test "$(cat /player/save-link)" = "persistent save"; flock -n /player/lock true'
echo 'Synthetic NFS storage and container-recreation checks passed. Wine and two-node checks remain separate.'
