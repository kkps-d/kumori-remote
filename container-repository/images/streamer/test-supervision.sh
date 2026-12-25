#!/bin/bash
# Exercise lifecycle behavior without Docker, root, or virtual input devices.
set -euo pipefail
source_dir=$(cd -- "$(dirname -- "$0")" && pwd)
temporary=$(mktemp -d)
trap 'rm -rf "$temporary"' EXIT
mkdir -p "$temporary/bin" "$temporary/dev/kumori-gamepad"
ln -s /dev/null "$temporary/dev/kumori-gamepad/uinput"
ln -s /dev/null "$temporary/dev/kumori-gamepad/uhid"
sed "s|/dev/|$temporary/dev/|g" "$source_dir/supervise-gamepad.sh" >"$temporary/supervisor"
export PATH="$temporary/bin:$PATH" TEST_DIRECTORY="$temporary"
cat >"$temporary/bin/virtual-gamepad" <<'CONTROLLER'
#!/bin/bash
set -eu
trap 'echo controller-stopped >> "$TEST_DIRECTORY/events"; exit 0' TERM
[[ $1 == xbox360 ]]
if [[ ${TEST_MODE:-} == startup-exit ]]; then exit 0; fi
sleep 0.2
: > "$TEST_DIRECTORY/ready"
if [[ ${TEST_MODE:-} == controller-exit ]]; then
    sleep 0.2
    exit 0
fi
while true; do sleep 0.05; done
CONTROLLER
cat >"$temporary/bin/curl" <<'CURL'
#!/bin/bash
[[ -f $TEST_DIRECTORY/ready ]]
CURL
cat >"$temporary/bin/workload" <<'WORKLOAD'
#!/bin/bash
set -eu
[[ -f $TEST_DIRECTORY/ready ]]
[[ $KUMORI_GAMEPAD_PORT == 8081 && $SDL_HIDAPI_UDEV == 0 && $SDL_JOYSTICK_DISABLE_UDEV == 1 ]]
if [[ ${TEST_MODE:-} == ordered-stop ]]; then
    bash -c 'trap "exit 42" TERM; touch "$TEST_DIRECTORY/helper-ready"; while true; do sleep 0.05; done' &
    helper=$!
    until [[ -f $TEST_DIRECTORY/helper-ready ]]; do sleep 0.01; done
    stop_ordered() {
        # A helper must survive until the launcher explicitly stops it.
        sleep 0.15
        kill -0 "$helper"
        echo launcher-stopping >> "$TEST_DIRECTORY/events"
        kill -TERM "$helper"
        helper_status=0
        wait "$helper" || helper_status=$?
        [[ $helper_status == 42 ]]
        echo workload-stopped >> "$TEST_DIRECTORY/events"
        exit 0
    }
    trap stop_ordered TERM
else
    trap 'echo workload-stopped >> "$TEST_DIRECTORY/events"; exit 0' TERM
fi
echo workload-started >> "$TEST_DIRECTORY/events"
if [[ ${TEST_MODE:-} == normal ]]; then exit 7; fi
while true; do sleep 0.05; done
WORKLOAD
chmod +x "$temporary/bin/"*

run_case() {
    local mode=$1 expected=$2 status=0
    rm -f "$temporary/ready" "$temporary/events"
    TEST_MODE=$mode bash "$temporary/supervisor" workload || status=$?
    [[ $status == "$expected" ]]
    [[ $(tail -n 1 "$temporary/events") == controller-stopped || $mode == controller-exit ]]
}
rm -f "$temporary/ready" "$temporary/events"
status=0
TEST_MODE=startup-exit bash "$temporary/supervisor" workload 2>"$temporary/error" || status=$?
[[ $status == 1 && ! -e $temporary/events ]]
[[ $(cat "$temporary/error") == *'controller failed to become ready'* ]]

run_case normal 7
run_case controller-exit 1
[[ $(tail -n 1 "$temporary/events") == workload-stopped ]]

rm -f "$temporary/ready" "$temporary/events"
TEST_MODE=ordered-stop bash "$temporary/supervisor" workload &
supervisor=$!
for ((attempt = 0; attempt < 100; attempt++)); do
    if [[ -f $temporary/events ]]; then break; fi
    sleep 0.05
done
kill -TERM "$supervisor"
status=0
wait "$supervisor" || status=$?
[[ $status == 143 ]]
[[ $(sed -n '2p' "$temporary/events") == launcher-stopping ]]
[[ $(tail -n 2 "$temporary/events") == $'workload-stopped\ncontroller-stopped' ]]

[[ $(stat -c %a "$temporary/dev/kumori-gamepad") == 700 ]]
[[ $(readlink "$temporary/dev/uinput") == "$temporary/dev/kumori-gamepad/uinput" ]]
[[ $(readlink "$temporary/dev/uhid") == "$temporary/dev/kumori-gamepad/uhid" ]]
rm "$temporary/dev/kumori-gamepad/uhid"
status=0
bash "$temporary/supervisor" workload 2>"$temporary/error" || status=$?
[[ $status == 1 ]]
[[ $(cat "$temporary/error") == *'missing character device uhid'* ]]
echo 'Gamepad supervision checks passed'
