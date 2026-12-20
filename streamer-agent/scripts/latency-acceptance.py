#!/usr/bin/env python3
"""Compare isolated baseline/candidate input-to-decoded-frame latency and RTP loss recovery."""

import argparse
import os
import json
import hashlib
from pathlib import Path
import subprocess
import time
import urllib.request
import uuid


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--baseline", type=Path, required=True)
    parser.add_argument("--candidate", type=Path, required=True)
    parser.add_argument("--output", type=Path, required=True)
    parser.add_argument("--image", default="kumori/streamer:dev")
    parser.add_argument("--seconds", type=int, default=35)
    parser.add_argument("--trials", type=int, default=3)
    parser.add_argument("--device", action="append", required=True)
    args = parser.parse_args()
    output = args.output.resolve()
    output.mkdir(parents=True, exist_ok=True)
    if list(output.glob("*-trial*.json")) or (output / "results.json").exists():
        parser.error("Use a fresh output directory; samples must not be overwritten")
    root = Path(__file__).resolve().parents[2]
    viewer = output / "latency-viewer.mjs"
    viewer_source = (
        Path(__file__)
        .with_name("latency-viewer.mjs")
        .read_text()
        .replace(
            "../../web-stream-client/node_modules/playwright/index.mjs",
            (root / "web-stream-client/node_modules/playwright/index.mjs").as_uri(),
        )
    )
    viewer.write_text(viewer_source)
    scene_source = output / "latency-scene.c"
    scene_source.write_text(Path(__file__).with_name("latency-scene.c").read_text())
    scene = output / "latency-scene"
    subprocess.run(
        [
            "cc",
            "-O2",
            "-Wall",
            "-Wextra",
            str(scene_source),
            "-lX11",
            "-o",
            str(scene),
        ],
        check=True,
    )
    prefix = "kumori-latency-" + uuid.uuid4().hex[:10]
    network = prefix + "-net"

    def docker(*parts, check=True):
        return subprocess.run(
            ["docker", *parts], check=check, text=True, capture_output=True, timeout=45
        )

    gpu_arguments = []
    for device in args.device:
        gpu_arguments += [
            "--device",
            device,
            "--group-add",
            str(os.stat(device).st_gid),
        ]
    image_id = docker(
        "image", "inspect", "--format", "{{.Id}}", args.image
    ).stdout.strip()
    fingerprints = {}
    for name, binary in [("baseline", args.baseline), ("candidate", args.candidate)]:
        with binary.open("rb") as stream:
            fingerprints[name] = hashlib.file_digest(stream, "sha256").hexdigest()
    results = []
    docker("network", "create", "--label", "kumori.local-acceptance=" + prefix, network)
    try:
        for loss in ["0", "0.05"]:
            for trial in range(args.trials):
                builds = [("baseline", args.baseline), ("candidate", args.candidate)]
                if trial % 2:
                    builds.reverse()
                for build, binary in builds:
                    name = prefix + "-" + build
                    label = f"{build}-loss{loss}-trial{trial}"
                    try:
                        docker(
                            "run",
                            "-d",
                            "--pull",
                            "never",
                            "--name",
                            name,
                            "--label",
                            "kumori.local-acceptance=" + prefix,
                            "--network",
                            network,
                            "--cap-add",
                            "NET_ADMIN",
                            *gpu_arguments,
                            "--shm-size",
                            "512m",
                            "-p",
                            "127.0.0.1::8080/tcp",
                            "-e",
                            "DISPLAY_WIDTH=1280",
                            "-e",
                            "DISPLAY_HEIGHT=720",
                            "-e",
                            "DISPLAY_FPS=60",
                            "-e",
                            "CONTAINERZ_AGENT_PORT=8080",
                            "-e",
                            "CONTAINERZ_AGENT_BIND_ADDRESS=0.0.0.0",
                            "-e",
                            "ENABLE_SSH=0",
                            "-e",
                            "KUMORI_LINUX_VIDEO_PATH=gpu",
                            "--mount",
                            f"type=bind,src={binary.resolve()},dst=/usr/local/bin/streamer-agent,readonly",
                            "--mount",
                            f"type=bind,src={scene},dst=/tmp/latency-scene,readonly",
                            args.image,
                            "start-streamer",
                            "/tmp/latency-scene",
                        )
                        port = (
                            docker("port", name, "8080/tcp")
                            .stdout.strip()
                            .rsplit(":", 1)[1]
                        )
                        url = "http://127.0.0.1:" + port
                        for _ in range(90):
                            try:
                                with urllib.request.urlopen(
                                    url + "/capabilities", timeout=2
                                ):
                                    break
                            except Exception:
                                if (
                                    docker(
                                        "inspect", "-f", "{{.State.Running}}", name
                                    ).stdout.strip()
                                    != "true"
                                ):
                                    raise RuntimeError(
                                        "temporary runtime exited before readiness"
                                    )
                                time.sleep(0.5)
                        else:
                            raise RuntimeError("temporary agent failed startup")
                        if loss != "0":
                            docker(
                                "exec",
                                "-u",
                                "0",
                                name,
                                "tc",
                                "qdisc",
                                "replace",
                                "dev",
                                "eth0",
                                "root",
                                "netem",
                                "loss",
                                loss + "%",
                                "seed",
                                "42",
                            )
                        print("Measuring " + label, flush=True)
                        subprocess.run(
                            [
                                "node",
                                str(viewer),
                                url,
                                str(output / (label + ".json")),
                                str(args.seconds),
                            ],
                            check=True,
                            timeout=args.seconds + 150,
                        )
                        result = json.loads((output / (label + ".json")).read_text())
                        result.update(build=build, lossPercent=float(loss), trial=trial)
                        results.append(result)
                    finally:
                        logs = docker("logs", name, check=False)
                        (output / (label + ".log")).write_text(
                            logs.stdout + logs.stderr
                        )
                        docker("stop", "-t", "5", name, check=False)
                        docker("rm", "-f", name, check=False)
    finally:
        docker("network", "rm", network, check=False)
        assert not docker(
            "ps", "-aq", "--filter", "label=kumori.local-acceptance=" + prefix
        ).stdout.strip()
        assert not docker(
            "network", "ls", "-q", "--filter", "label=kumori.local-acceptance=" + prefix
        ).stdout.strip()
        (output / "results.json").write_text(
            json.dumps(
                {
                    "scope": "local synthetic input to decoded browser frame, not physical display or public TURN",
                    "cleanupVerified": True,
                    "binarySha256": fingerprints,
                    "runtimeImageId": image_id,
                    "trials": args.trials,
                    "secondsPerRun": args.seconds,
                    "viewerSha256": hashlib.sha256(viewer_source.encode()).hexdigest(),
                    "sceneSha256": hashlib.sha256(
                        scene_source.read_bytes()
                    ).hexdigest(),
                    "results": results,
                },
                indent=2,
            )
        )
        print("Temporary containers/network removed", flush=True)


if __name__ == "__main__":
    main()
