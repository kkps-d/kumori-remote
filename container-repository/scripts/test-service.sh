#!/bin/bash
set -euo pipefail
module_dir=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/.." && pwd)
temporary=$(mktemp -d)
project=kumori-repository-service-smoke-$$
export REPOSITORY_LAN_ADDRESS=127.0.0.1 REPOSITORY_LAN_SUBNET='*'
export REPOSITORY_HTTP_PORT=${SERVICE_TEST_HTTP_PORT:-18090}
export REPOSITORY_NFS_PORT=${SERVICE_TEST_NFS_PORT:-24049}
export REPOSITORY_ADMIN_SECRET=$temporary/admin_password REPOSITORY_CATALOG_SECRET=$temporary/catalog_token
compose=(docker compose -p "$project" -f "$module_dir/compose.yaml")
client_volume=$project-client
cleanup() {
    docker rm -f "$project-client" >/dev/null 2>&1 || true
    docker volume rm "$client_volume" >/dev/null 2>&1 || true
    "${compose[@]}" down --volumes >/dev/null
    rm -rf -- "$temporary"
}
trap cleanup EXIT
printf 'isolated-service-test-password' >"$REPOSITORY_ADMIN_SECRET"
printf 'isolated-service-test-catalog-token' >"$REPOSITORY_CATALOG_SECRET"
chmod 644 "$REPOSITORY_ADMIN_SECRET" "$REPOSITORY_CATALOG_SECRET"
"${compose[@]}" up -d --no-build repository nfs
mkdir -p "$temporary/installation/bin"
printf 'synthetic game' >"$temporary/installation/bin/game.exe"
tar -C "$temporary/installation" -cf - . | "${compose[@]}" run --rm -T staging synthetic-installation
python3 - "$REPOSITORY_HTTP_PORT" <<'PY'
import http.cookiejar, json, sys, time, urllib.request
base = 'http://127.0.0.1:' + sys.argv[1] + '/api/v1'
client = urllib.request.build_opener(urllib.request.HTTPCookieProcessor(http.cookiejar.CookieJar()))
csrf = ''
def request(route, body=None):
    headers = {'Content-Type': 'application/json', 'X-CSRF-Token': csrf}
    data = None if body is None else json.dumps(body).encode()
    with client.open(urllib.request.Request(base + route, data=data, headers=headers), timeout=10) as response:
        return json.load(response)
csrf = request('/login', {'password': 'isolated-service-test-password'})['csrf_token']
definition = {
    'software_id': 'synthetic-game', 'software_version': 'first', 'software_name': 'Synthetic Game',
    'description': '', 'software_platform': 'Linux', 'execution_environment': 'Linux amd64',
    'container_image': 'kumori/synthetic:dev', 'cover_image': '', 'instructions': '',
    'mounts': [{'purpose': 'software', 'container_path': '/opt/game'}, {'purpose': 'player', 'container_path': '/home/player/data'}],
    'launch_profile': {'width_px':1280,'height_px':720,'frames_per_second':60,'quality_preset':'','arguments':[],'environment':{}},
    'resource_estimates': {'cpu_cores':0,'memory_gib':0,'graphics_memory_gib':0,'installation_gib':0},
}
request('/software', definition)
route = '/software/synthetic-game/versions/first'
operation = request(route + '/operations', {'staging_directory':'synthetic-installation'})
for attempt in range(100):
    result = next(item for item in request('/operations') if item['operation_id'] == operation['operation_id'])
    if result['status'] != 'running':
        assert result['status'] == 'succeeded', result
        break
    time.sleep(.1)
else:
    raise RuntimeError('publication did not finish')
request(route + '/activate', {})
assert request('/catalog')[0]['software_storage']['export_path'] == '/synthetic-game/first'
assert request('/staging') == []
PY
ready=0
for ((attempt = 0; attempt < 30; attempt++)); do
    if "${compose[@]}" logs nfs | rg -i 'ready and waiting' >/dev/null; then
        ready=1
        break
    fi
    sleep 1
done
if ((ready == 0)); then
    "${compose[@]}" logs nfs
    exit 1
fi
docker volume create --driver local --opt type=nfs \
    --opt "o=addr=127.0.0.1,port=$REPOSITORY_NFS_PORT,nfsvers=4.2,ro,hard" \
    --opt device=:/synthetic-game/first "$client_volume" >/dev/null
docker run --rm --name "$project-client" --user 1000:1000 \
    --mount "type=volume,src=$client_volume,dst=/game,readonly,volume-nocopy" \
    ubuntu:26.04 timeout 180s bash -ec 'test "$(cat /game/bin/game.exe)" = "synthetic game"; if touch /game/write-test 2>/dev/null; then exit 1; fi'
echo 'Packaged service, staging helper, publication and production NFS export checks passed.'
