#!/usr/bin/env python3
"""Drive real virtual controllers and assert SDL observations in Kumori containers."""

import argparse
import json
import subprocess
import time
from pathlib import Path

NEUTRAL = {
    "buttons": [],
    "left_stick": [0, 0],
    "right_stick": [0, 0],
    "left_trigger": 0,
    "right_trigger": 0,
}
DIAGONAL = {
    "buttons": ["south", "east", "dpad_up", "dpad_left", "left_bumper", "right_stick"],
    "left_stick": [0.5, -0.75],
    "right_stick": [-1, 1],
    "left_trigger": 0.25,
    "right_trigger": 0.75,
}
REVERSE = {
    "buttons": [
        "west",
        "north",
        "dpad_down",
        "dpad_right",
        "right_bumper",
        "left_stick",
    ],
    "left_stick": [1, -1],
    "right_stick": [-0.4, 0.6],
    "left_trigger": 1,
    "right_trigger": 0.1,
}


def docker(*args, check=True):
    return subprocess.run(
        ["docker", *args], capture_output=True, text=True, check=check, timeout=30
    )


def request(container, method, path, payload=None, expected_status=200):
    args = ["exec", container, "curl", "-sS", "--max-time", "2", "-w", "\n%{http_code}"]
    if payload is not None:
        args += ["-H", "Content-Type: application/json", "-d", json.dumps(payload)]
    result = docker(*args, "-X", method, f"http://127.0.0.1:8081{path}", check=False)
    if result.returncode:
        raise RuntimeError(result.stderr.strip() or result.stdout.strip())
    body, status = result.stdout.rsplit("\n", 1)
    assert int(status) == expected_status, (status, body)
    return json.loads(body) if body else None


def eventually(description, read, timeout=15):
    deadline = time.monotonic() + timeout
    while time.monotonic() < deadline:
        result = read()
        if result:
            return result
        time.sleep(0.1)
    raise RuntimeError(f"Timed out waiting for {description}")


def observations(container):
    result = docker("logs", container)
    return [
        json.loads(line) for line in result.stdout.splitlines() if line.startswith("{")
    ]


def last_state(container):
    return next(
        (
            event["state"]
            for event in reversed(observations(container))
            if event["event"] == "state"
        ),
        None,
    )


def matches(observed, expected):
    if observed is None or set(observed["buttons"]) != set(expected["buttons"]):
        return False
    # DualSense HID reports quantize analog state to 8 bits.
    actual_axes = [
        *observed["left_stick"],
        *observed["right_stick"],
        observed["left_trigger"],
        observed["right_trigger"],
    ]
    expected_axes = [
        *expected["left_stick"],
        *expected["right_stick"],
        expected["left_trigger"],
        expected["right_trigger"],
    ]
    return all(
        abs(actual - target) < 0.013
        for actual, target in zip(actual_axes, expected_axes)
    )


def test_profile(image, profile, graphics_devices):
    containers = []

    def run(*args):
        container = docker(
            "run", "-d", "--pull=never", "--network=none", *args
        ).stdout.strip()
        containers.append(container)
        return container

    try:
        writer_node = "/dev/uinput" if profile == "xbox360" else "/dev/uhid"
        writer = run(
            "--cap-drop=ALL",
            "--device",
            f"{writer_node}:{writer_node}:rw",
            "--entrypoint",
            "virtual-gamepad",
            image,
            profile,
        )

        def read_device_paths():
            try:
                info = request(writer, "GET", "/device")
            except RuntimeError:
                return None
            assert info["profile"] == profile
            paths = [Path(path) for path in info["paths"]]
            events = [path for path in paths if path.name.startswith("event")]
            hidraw = next(
                (path for path in paths if path.name.startswith("hidraw")), None
            )
            needed = [*events, hidraw] if profile == "dualsense" else events
            if events and all(path and path.exists() for path in needed):
                return events, hidraw
            return None

        event_nodes, hidraw = eventually(f"{profile} device nodes", read_device_paths)
        devices = []
        for path in event_nodes:
            devices += ["--device", f"{path}:{path}:r"]
        entrypoint = []
        command = ["start-display", "gamepad-tester", "--log-events"]
        if hidraw:
            # SDL's native DualSense path opens the dedicated raw HID node read/write.
            devices += ["--device", f"{hidraw}:{hidraw}:rw"]
            entrypoint = ["--entrypoint", "/usr/bin/tini"]
            command = [
                "--",
                "sh",
                "-ec",
                'chgrp "$CONTAINERZ_USER" "$1"; shift; exec /usr/local/bin/entrypoint.sh "$@"',
                "gamepad-tester",
                str(hidraw),
                *command,
            ]
        for path in graphics_devices:
            devices += ["--device", path]
        groups = []
        for gid in sorted(
            {path.stat().st_gid for path in [*event_nodes, *graphics_devices]} - {0}
        ):
            groups += ["--group-add", str(gid)]
        tester = run(*devices, *groups, *entrypoint, image, *command)

        def connected_in_fullscreen():
            events = observations(tester)
            return any(
                event == {"event": "ready", "fullscreen": True} for event in events
            ) and any(
                event["event"] == "connected" and event["profile"] == profile
                for event in events
            )

        eventually(f"fullscreen {profile} detection", connected_in_fullscreen)
        eventually(
            "initial neutral state", lambda: matches(last_state(tester), NEUTRAL)
        )
        for state in (DIAGONAL, REVERSE):
            request(writer, "PUT", "/state", {"state": state}, 204)
            eventually(
                "simultaneous buttons, sticks and independent triggers",
                lambda expected=state: matches(last_state(tester), expected),
                3,
            )
        invalid = {**REVERSE, "right_trigger": 1.5}
        request(writer, "PUT", "/state", {"state": invalid}, 422)
        assert matches(last_state(tester), REVERSE), (
            "Rejected state changed the controller"
        )
        request(writer, "DELETE", "/state", expected_status=204)
        eventually(
            "explicit neutral reset", lambda: matches(last_state(tester), NEUTRAL)
        )

        request(writer, "PUT", "/state", {"state": REVERSE, "hold_ms": 2500}, 204)
        eventually("timed hold", lambda: matches(last_state(tester), REVERSE), 2)
        eventually(
            "automatic neutral reset", lambda: matches(last_state(tester), NEUTRAL), 5
        )
        print(
            f"{profile}: fullscreen, all controls, invalid state rejection and neutral resets passed"
        )
    except Exception:
        for container in containers:
            result = docker("logs", "--tail", "25", container, check=False)
            print(container[:12], result.stdout, result.stderr)
        raise
    finally:
        for container in reversed(containers):
            docker("rm", "-f", container, check=False)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--image", default="kumori/gamepad-tools:dev")
    parser.add_argument("--profile", choices=("xbox360", "dualsense"))
    parser.add_argument("--graphics-device", type=Path, action="append", default=[])
    args = parser.parse_args()
    for profile in [args.profile] if args.profile else ["xbox360", "dualsense"]:
        test_profile(args.image, profile, args.graphics_device)


if __name__ == "__main__":
    main()
