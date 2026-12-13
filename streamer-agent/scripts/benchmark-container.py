#!/usr/bin/env python3
"""Run one actual gamescope capture sample in a temporary, isolated container."""

import argparse
import json
from pathlib import Path
import subprocess
import time
import urllib.request
import uuid


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--image", required=True)
    parser.add_argument("--binary", type=Path)
    parser.add_argument("--output", type=Path, required=True)
    parser.add_argument("--path", choices=["auto", "cpu", "gpu"], required=True)
    parser.add_argument("--width", type=int, required=True)
    parser.add_argument("--height", type=int, required=True)
    parser.add_argument("--fps", type=int, required=True)
    parser.add_argument("--output-width", type=int)
    parser.add_argument("--output-height", type=int)
    parser.add_argument("--bitrate", type=int, default=25000)
    parser.add_argument("--encoder", default="nvenc")
    parser.add_argument("--gpu", choices=["nvidia", "amd"], default="nvidia")
    parser.add_argument("--device", action="append", default=[])
    parser.add_argument(
        "--amd-device", type=Path, help="GPU sysfs device for AMD sampling"
    )
    parser.add_argument("--mount", action="append", default=[])
    parser.add_argument("--port", type=int, default=18080)
    parser.add_argument("--seconds", type=int, default=30)
    parser.add_argument("--warmup", type=int, default=10)
    parser.add_argument("--updates", default="[]")
    parser.add_argument("command", nargs=argparse.REMAINDER)
    args = parser.parse_args()
    if args.gpu == "amd" and not args.amd_device:
        parser.error("Pass --amd-device /sys/class/drm/cardN/device for AMD sampling")
    output = args.output.resolve()
    if (output / "viewer.json").exists():
        parser.error("Use a fresh output directory")
    output.mkdir(parents=True, exist_ok=True)
    (output / "pacing").mkdir(exist_ok=True)
    name = "kumori-video-bench-" + uuid.uuid4().hex[:10]
    command = [
        "docker",
        "run",
        "-d",
        "--name",
        name,
        "--network",
        "host",
        "--shm-size",
        "512m",
    ]
    devices = args.device
    if not devices and args.gpu == "nvidia":
        devices = ["nvidia.com/gpu=all"]
    if not devices:
        parser.error("Pass the selected AMD DRM devices with --device")
    for device in devices:
        command += ["--device", device]
    environment = dict(
        DISPLAY_WIDTH=args.width,
        DISPLAY_HEIGHT=args.height,
        DISPLAY_FPS=args.fps,
        CONTAINERZ_AGENT_PORT=args.port,
        CONTAINERZ_AGENT_BIND_ADDRESS="127.0.0.1",
        KUMORI_LINUX_VIDEO_PATH=args.path,
        KUMORI_VIDEO_BENCHMARK_DIR="/measure",
        GAME_STREAM_TELEMETRY_DIR="/measure/pacing",
        RUST_LOG="info",
    )
    if args.gpu == "nvidia":
        environment.update(GST_GL_PLATFORM="egl", GST_GL_API="opengl3")
    for key, value in environment.items():
        command += ["-e", f"{key}={value}"]
    command += ["--mount", f"type=bind,src={output},dst=/measure"]
    if args.binary:
        command += [
            "--mount",
            f"type=bind,src={args.binary.resolve()},dst=/usr/local/bin/streamer-agent,readonly",
        ]
    for mount in args.mount:
        command += ["--mount", mount]
    scene = args.command
    if scene and scene[0] == "--":
        scene = scene[1:]
    if not scene:
        scene = ["vkcube", "--width", str(args.width), "--height", str(args.height)]
    command += [args.image, "start-streamer", *scene]
    (output / "command.json").write_text(json.dumps(command, indent=2))
    subprocess.run(command, check=True, stdout=subprocess.DEVNULL)
    try:
        address = f"http://127.0.0.1:{args.port}"
        deadline = time.monotonic() + 90
        while True:
            try:
                with urllib.request.urlopen(
                    address + "/capabilities", timeout=10
                ) as response:
                    capabilities = json.load(response)
                break
            except Exception:
                if time.monotonic() >= deadline:
                    raise RuntimeError("Agent startup timed out")
                time.sleep(0.5)
        (output / "capabilities.json").write_text(json.dumps(capabilities, indent=2))
        settings = dict(
            encoder=args.encoder,
            width=args.output_width or args.width,
            height=args.output_height or args.height,
            framerate=args.fps,
            bitrateKbps=args.bitrate,
        )
        measure = [
            "python3",
            str(Path(__file__).with_name("measure-video.py")),
            "--url",
            address,
            "--container",
            name,
            "--output",
            str(output),
            "--gpu",
            args.gpu,
            "--seconds",
            str(args.seconds),
            "--warmup",
            str(args.warmup),
            "--settings",
            json.dumps(settings),
            "--updates",
            args.updates,
            "--pacing-file",
            str(output / "pacing/frames.json"),
            "--require-picture",
        ]
        if args.amd_device:
            measure += ["--amd-device", str(args.amd_device)]
        with (output / "measure.log").open("w") as log:
            subprocess.run(measure, stdout=log, stderr=subprocess.STDOUT, check=True)
    finally:
        subprocess.run(["docker", "stop", "-t", "10", name], stdout=subprocess.DEVNULL)
        with (output / "agent.log").open("w") as log:
            subprocess.run(
                ["docker", "logs", name], stdout=log, stderr=subprocess.STDOUT
            )
        subprocess.run(["docker", "rm", name], stdout=subprocess.DEVNULL)


if __name__ == "__main__":
    main()
