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
FIRST_TRIGGER_PRESS = {**NEUTRAL, "left_trigger": 0.4, "right_trigger": 0.6}
DIAGONAL = {
    "buttons": [
        "south",
        "east",
        "dpad_up",
        "dpad_left",
        "left_bumper",
        "right_stick",
        "back",
        "guide",
    ],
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
        "start",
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


def request(
    container, method, path, payload=None, expected_status=200, generation=None
):
    args = ["exec", container, "curl", "-sS", "--max-time", "5", "-w", "\n%{http_code}"]
    if generation is not None:
        args += ["-H", f'If-Match: "{generation}"']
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
        for state in (FIRST_TRIGGER_PRESS, DIAGONAL, REVERSE):
            request(writer, "PUT", "/state", {"state": state}, 204)
            eventually(
                "simultaneous buttons, sticks and independent triggers",
                lambda expected=state: matches(last_state(tester), expected),
                3,
            )
        invalid = {**REVERSE, "right_trigger": 1.5}
        request(writer, "PUT", "/state", {"state": invalid}, 422)
        assert matches(
            last_state(tester), REVERSE
        ), "Rejected state changed the controller"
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


def test_hot_swap(image, graphics_devices):
    workloads = []
    with open("/proc/devices") as devices:
        hidraw_major = next(
            line.split()[0] for line in devices if line.split()[-1:] == ["hidraw"]
        )
    try:
        for _ in range(2):
            graphics = []
            for path in graphics_devices:
                graphics += [
                    "--device",
                    str(path),
                    "--group-add",
                    str(path.stat().st_gid),
                ]
            workload = docker(
                "run",
                "-d",
                "--pull=never",
                "--network=none",
                "--device",
                "/dev/uinput:/dev/kumori-gamepad/uinput:rw",
                "--device",
                "/dev/uhid:/dev/kumori-gamepad/uhid:rw",
                "--security-opt",
                "no-new-privileges",
                "--device-cgroup-rule",
                "c 13:* rwm",
                "--device-cgroup-rule",
                f"c {hidraw_major}:* rwm",
                *graphics,
                "--entrypoint",
                "/usr/bin/tini",
                image,
                "--",
                "start-gamepad-workload",
                "start-display",
                "gamepad-tester",
                "--log-events",
            ).stdout.strip()
            workloads.append(workload)

        def ready(workload):
            return {"event": "ready", "fullscreen": True} in observations(workload)

        def device(workload):
            try:
                return request(workload, "GET", "/device")
            except RuntimeError:
                return None

        def selection(workload, profile, previous):
            return request(
                workload,
                "PUT",
                "/device",
                {"profile": profile},
                generation=previous["generation"],
            )

        def connections(workload):
            return [
                entry["profile"] if entry["event"] == "connected" else "none"
                for entry in observations(workload)
                if entry["event"] in ("connected", "disconnected")
            ]

        def expect_connections(workload, expected):
            eventually(
                f"controller transitions {expected}",
                lambda: connections(workload) == expected,
            )

        def expect_state(workload, state):
            eventually(
                "SDL controller state", lambda: matches(last_state(workload), state)
            )

        def drive(workload, attached, state):
            request(
                workload,
                "PUT",
                "/state",
                {"state": state, "hold_ms": 30_000},
                204,
                attached["generation"],
            )

        def expect_gyro(workload, expected, since=0):
            def read():
                for entry in observations(workload)[since:]:
                    if entry["event"] == "gyroscope" and all(
                        abs(actual - target) < 0.2
                        for actual, target in zip(entry["degrees_per_second"], expected)
                    ):
                        return True
                return False

            eventually(f"gyro {expected} in SDL", read)

        def expect_nodes(workload, attached):
            output = docker(
                "exec",
                "--user",
                "player",
                workload,
                "sh",
                "-ec",
                "test ! -w /dev/uinput; test ! -w /dev/uhid; "
                "for node in /dev/input/event* /dev/input/js* /dev/hidraw*; do "
                'if [ -c "$node" ]; then printf "%s\n" "$node"; fi; done',
            ).stdout.splitlines()
            assert set(output) == set(attached["paths"]), (output, attached)

        a, b = workloads
        for workload in workloads:
            eventually(
                "fullscreen tester ready", lambda workload=workload: ready(workload)
            )
        start_a = eventually("workload A API", lambda: device(a))
        start_b = eventually("workload B API", lambda: device(b))
        for workload, attached in [(a, start_a), (b, start_b)]:
            assert attached["profile"] == "none"
            assert connections(workload) == []
            expect_nodes(workload, attached)

        xbox_a = selection(a, "xbox360", start_a)
        xbox_b = selection(b, "xbox360", start_b)
        assert not set(xbox_a["paths"]) & set(xbox_b["paths"])
        for workload, attached, state in [(a, xbox_a, DIAGONAL), (b, xbox_b, REVERSE)]:
            expect_connections(workload, ["xbox360"])
            expect_state(workload, NEUTRAL)
            expect_nodes(workload, attached)
            drive(workload, attached, FIRST_TRIGGER_PRESS)
            expect_state(workload, FIRST_TRIGGER_PRESS)
            drive(workload, attached, state)
            expect_state(workload, state)
        assert selection(a, "xbox360", xbox_a) == xbox_a
        request(
            a,
            "PUT",
            "/state",
            {"state": {**NEUTRAL, "gyroscope": [1, 0, 0]}},
            422,
            xbox_a["generation"],
        )
        baseline = observations(b)

        ps_a = selection(a, "dualsense", xbox_a)
        expect_connections(a, ["xbox360", "none", "dualsense"])
        expect_state(a, NEUTRAL)
        # SDL must preserve the mapped released trigger baseline on the first press.
        # Values near half travel expose its generic initial-axis correction heuristic.
        drive(a, ps_a, FIRST_TRIGGER_PRESS)
        expect_state(a, FIRST_TRIGGER_PRESS)
        request(
            a, "DELETE", "/state", expected_status=204, generation=ps_a["generation"]
        )
        expect_state(a, NEUTRAL)
        expect_nodes(a, ps_a)
        request(a, "PUT", "/state", {"state": DIAGONAL}, 412, xbox_a["generation"])
        request(
            a, "DELETE", "/state", expected_status=412, generation=xbox_a["generation"]
        )
        request(a, "PUT", "/state", {"state": DIAGONAL}, 412)
        assert observations(b) == baseline
        assert matches(last_state(b), REVERSE)
        assert device(b) == xbox_b

        ps_b = selection(b, "dualsense", xbox_b)
        expect_connections(b, ["xbox360", "none", "dualsense"])
        expect_nodes(b, ps_b)
        assert not set(ps_a["paths"]) & set(ps_b["paths"])
        for workload, attached, angles, state in [
            (a, ps_a, [120, -230, 47], DIAGONAL),
            (b, ps_b, [-80, 32, -159], REVERSE),
        ]:
            drive(workload, attached, {**state, "gyroscope": angles})
            expect_state(workload, state)
            expect_gyro(workload, angles)
        request(
            a,
            "PUT",
            "/state",
            {"state": {**DIAGONAL, "gyroscope": [1601, 0, 0]}},
            422,
            ps_a["generation"],
        )
        since = len(observations(a))
        request(
            a,
            "PUT",
            "/state",
            {"state": {**DIAGONAL, "gyroscope": [-115, 23, 9]}, "hold_ms": 1000},
            204,
            ps_a["generation"],
        )
        expect_gyro(a, [-115, 23, 9], since)
        expect_gyro(a, [0, 0, 0], since)
        expect_state(a, NEUTRAL)
        drive(a, ps_a, {**DIAGONAL, "gyroscope": [120, -230, 47]})
        expect_state(a, DIAGONAL)
        baseline = observations(b)

        detached = selection(a, "none", ps_a)
        assert detached["paths"] == []
        expect_connections(a, ["xbox360", "none", "dualsense", "none"])
        expect_nodes(a, detached)
        request(a, "GET", "/state", expected_status=503)
        request(a, "PUT", "/state", {"state": DIAGONAL}, 503, detached["generation"])
        again = selection(a, "xbox360", detached)
        expect_connections(a, ["xbox360", "none", "dualsense", "none", "xbox360"])
        expect_state(a, NEUTRAL)
        expect_nodes(a, again)
        assert observations(b) == baseline
        assert device(b) == ps_b
        print(
            "Two workloads: isolated Xbox and DualSense, hot swap, new buttons and gyro passed"
        )
    except Exception:
        for workload in workloads:
            result = docker("logs", "--tail", "40", workload, check=False)
            print(workload[:12], result.stdout, result.stderr)
        raise
    finally:
        for workload in reversed(workloads):
            docker("stop", "--time", "5", workload, check=False)
            docker("rm", "-f", workload, check=False)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--image", default="kumori/gamepad-tools:dev")
    mode = parser.add_mutually_exclusive_group()
    mode.add_argument("--profile", choices=("xbox360", "dualsense"))
    mode.add_argument("--hot-swap", action="store_true")
    parser.add_argument("--graphics-device", type=Path, action="append", default=[])
    args = parser.parse_args()
    if args.hot_swap:
        test_hot_swap(args.image, args.graphics_device)
        return
    for profile in [args.profile] if args.profile else ["xbox360", "dualsense"]:
        test_profile(args.image, profile, args.graphics_device)


if __name__ == "__main__":
    main()
