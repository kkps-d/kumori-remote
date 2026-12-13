#!/usr/bin/env python3
"""Measure an already running agent with the same loopback receiver on either GPU vendor."""

import argparse
import csv
from datetime import datetime
import json
import os
from pathlib import Path
import statistics
import subprocess
import threading
import time


def read_csv(path, dictionaries=True):
    with path.open() as file:
        return list(csv.DictReader(file) if dictionaries else csv.reader(file))


def percentile(values, fraction):
    values = sorted(values)
    if not values:
        return None
    return values[round((len(values) - 1) * fraction)]


def gpu_summary(directory, start, end):
    path = directory / "gpu.csv"
    if not path.exists():
        return {}
    devices = {}
    for row in read_csv(path, dictionaries=False):
        if not row:
            continue
        try:
            if row[0].isdigit():
                timestamp = int(row[0])
                device, values = "amd", [float(row[1]), None, None]
            else:
                timestamp = (
                    datetime.strptime(
                        row[0].strip(), "%Y/%m/%d %H:%M:%S.%f"
                    ).timestamp()
                    * 1000
                )
                device = row[1].strip() if len(row) == 5 else "nvidia"
                values = [float(value.strip()) for value in row[-3:]]
            if start <= timestamp <= end:
                devices.setdefault(device, []).append(values)
        except (ValueError, IndexError):
            continue
    return {
        device: {
            name: statistics.mean(values) if values else None
            for index, name in enumerate(
                ["meanGpuPercent", "meanEncoderPercent", "meanPowerWatts"]
            )
            if (values := [row[index] for row in rows if row[index] is not None])
            or index == 0
        }
        for device, rows in devices.items()
    }


def source_counters(directory, start, end):
    files = list(directory.glob("*/counters.csv"))
    if len(files) != 1:
        return {}
    rows = [row for row in read_csv(files[0]) if start <= int(row["unix_ms"]) <= end]
    if len(rows) < 2:
        return {}
    first, last = rows[0], rows[-1]
    duration = (int(last["unix_ms"]) - int(first["unix_ms"])) / 1000
    return {
        "durationSeconds": duration,
        "sourceBuffersPerSecond": (
            int(last["source_buffers"]) - int(first["source_buffers"])
        )
        / duration,
        "encoderInputsPerSecond": (
            int(last["encoder_inputs"]) - int(first["encoder_inputs"])
        )
        / duration,
        "sourceMinusEncoderInputs": (
            int(last["source_buffers"]) - int(first["source_buffers"])
        )
        - (int(last["encoder_inputs"]) - int(first["encoder_inputs"])),
        **{
            field: int(last[field]) - int(first[field])
            for field in [
                "unmatched_outputs",
                "evicted_timestamps",
                "discarded_samples",
            ]
        },
    }


def game_pacing(directory, start, end):
    path = directory / "pacing.jsonl"
    if not path.exists():
        return {}
    rows = [json.loads(line) for line in path.read_text().splitlines()]
    rows = [row for row in rows if start <= row["unix_ms"] <= end]
    if len(rows) < 2:
        return {}
    first, last = rows[0], rows[-1]
    # Snapshot polling can read the same producer snapshot more than once.
    # Align frame counts with their producer timestamps, not the collector's reads.
    duration = (last["lastFrameMs"] - first["lastFrameMs"]) / 1000
    if duration <= 0:
        return {}
    intervals = last["intervals"] - first["intervals"]
    bounds = [4, 8, 12, 16.7, 20, 25, 33.4, 50, 75, 100, 250, 500, 1000]
    buckets = [new - old for old, new in zip(first["buckets"], last["buckets"])]
    return {
        "presentedFps": (last["presented"] - first["presented"]) / duration,
        "meanPresentationIntervalMs": (
            (last["sumNanoseconds"] - first["sumNanoseconds"]) / intervals / 1e6
            if intervals
            else None
        ),
        "intervals": intervals,
        "cumulativeIntervalCounts": dict(zip(map(str, bounds), buckets)),
    }


def summarize(directory, warmup):
    viewer = json.loads((directory / "viewer.json").read_text())
    samples = viewer["samples"]
    if len(samples) <= warmup:
        raise RuntimeError("The receiver did not complete the measurement interval")
    first, last = samples[max(0, warmup - 1)], samples[-1]
    start, end = first["time"], last["time"]
    duration = (end - start) / 1000
    frames = [
        row
        for file in directory.glob("*/frames.csv")
        for row in read_csv(file)
        if start <= int(row["unix_ms"]) <= end
    ]
    timings = {}
    for field in ["preprocessing_ms", "encoding_ms", "source_to_h264_ms"]:
        values = [float(row[field]) for row in frames if row[field]]
        timings[field] = {
            "samples": len(values),
            **{f"p{p}": percentile(values, p / 100) for p in [50, 95, 99]},
        }
    processes = {}
    cpu_rows = read_csv(directory / "cpu.csv")
    for process in {row["process"] for row in cpu_rows}:
        rows = [
            row
            for row in cpu_rows
            if row["process"] == process and start <= int(row["unix_ms"]) <= end
        ]
        if rows:
            processes[process] = {
                "meanCpuPercent": statistics.mean(
                    float(row["cpu_percent"]) for row in rows
                ),
                "meanRssMiB": statistics.mean(float(row["rss_mib"]) for row in rows),
            }
    images = [sample["image"] for sample in samples[warmup:] if "image" in sample]
    return {
        "durationSeconds": duration,
        "decodedFps": (last.get("framesDecoded", 0) - first.get("framesDecoded", 0))
        / duration,
        "encodedFps": (last["agent"]["framesEncoded"] - first["agent"]["framesEncoded"])
        / duration,
        "receiverDroppedFrames": last.get("framesDropped", 0)
        - first.get("framesDropped", 0),
        "timings": timings,
        "processes": processes,
        "gpu": gpu_summary(directory, start, end),
        "sourceCounters": source_counters(directory, start, end),
        "gamePacing": game_pacing(directory, start, end),
        "minimumPictureVariance": min(
            (image["variance"] for image in images), default=None
        ),
        "inputOpenThroughout": all(
            sample.get("inputState") == "open" for sample in samples[warmup:]
        ),
        "audioPacketsReceived": last.get("audio", {}).get("packetsReceived", 0)
        - first.get("audio", {}).get("packetsReceived", 0),
        "failure": viewer.get("failure"),
    }


def process_ids(args):
    if args.container:
        top = subprocess.check_output(
            ["docker", "top", args.container, "-eo", "pid,comm"], text=True
        )
        return {
            fields[1]: int(fields[0])
            for line in top.splitlines()[1:]
            if (fields := line.split())[1]
            in ["streamer-agent", "gamescope-wl", "pipewire"]
        }
    if not args.agent_pid:
        raise ValueError("Supply --agent-pid or --container")
    result = {"streamer-agent": args.agent_pid}
    if args.compositor_pid:
        result["compositor"] = args.compositor_pid
    return result


def sample_cpu(directory, pids, stop, pacing_file=None):
    previous = {}
    last = time.monotonic()
    with (directory / "cpu.csv").open("w") as output:
        writer = csv.writer(output)
        writer.writerow(["unix_ms", "process", "cpu_percent", "rss_mib"])
        while not stop.wait(1):
            now = time.monotonic()
            for name, pid in pids.items():
                try:
                    fields = (
                        Path(f"/proc/{pid}/stat").read_text().rsplit(")", 1)[1].split()
                    )
                    ticks = int(fields[11]) + int(fields[12])
                    rss = int(fields[21]) * os.sysconf("SC_PAGE_SIZE") / 2**20
                    if name in previous:
                        cpu = (
                            (ticks - previous[name])
                            / os.sysconf("SC_CLK_TCK")
                            / (now - last)
                            * 100
                        )
                        writer.writerow([time.time_ns() // 1000000, name, cpu, rss])
                    previous[name] = ticks
                except (FileNotFoundError, ProcessLookupError):
                    pass
            if pacing_file:
                try:
                    snapshot = json.loads(pacing_file.read_text())
                    snapshot["unix_ms"] = time.time_ns() // 1000000
                    with (directory / "pacing.jsonl").open("a") as pacing:
                        pacing.write(json.dumps(snapshot) + "\n")
                except (OSError, ValueError):
                    pass
            output.flush()
            last = now


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--url", default="http://127.0.0.1:8080")
    parser.add_argument("--output", type=Path, required=True)
    parser.add_argument("--container")
    parser.add_argument(
        "--pacing-file", type=Path, help="Optional gamescope frame telemetry snapshot"
    )
    parser.add_argument("--agent-pid", type=int)
    parser.add_argument("--compositor-pid", type=int)
    parser.add_argument("--seconds", type=int, default=30)
    parser.add_argument("--warmup", type=int, default=10)
    parser.add_argument("--settings", default='{"bitrateKbps":25000}')
    parser.add_argument(
        "--updates", default="[]", help="JSON settings changes with an at second"
    )
    parser.add_argument("--gpu", choices=["nvidia", "amd", "none"], default="nvidia")
    parser.add_argument("--amd-device", type=Path, help="GPU sysfs device directory")
    parser.add_argument("--require-picture", action="store_true")
    parser.add_argument("--summarize-only", action="store_true")
    args = parser.parse_args()
    if args.gpu == "amd" and not args.amd_device and not args.summarize_only:
        parser.error("Supply --amd-device /sys/class/drm/cardN/device for AMD sampling")
    if args.seconds < 1 or args.warmup < 0:
        parser.error(
            "Measurement seconds must be positive and warm-up must be nonnegative"
        )
    directory = args.output.resolve()
    directory.mkdir(parents=True, exist_ok=True)
    if not args.summarize_only:
        if (directory / "viewer.json").exists():
            parser.error("Use a fresh output directory for every run")
        if args.seconds <= 0 or args.warmup < 0:
            parser.error("seconds must be positive and warmup must be nonnegative")
        pids = process_ids(args)
        if "streamer-agent" not in pids:
            parser.error("No streamer-agent process found")
        (directory / "run.json").write_text(
            json.dumps(vars(args), default=str, indent=2)
        )
        stop = threading.Event()
        monitor = threading.Thread(
            target=sample_cpu, args=(directory, pids, stop, args.pacing_file)
        )
        monitor.start()
        gpu = None
        gpu_file = (directory / "gpu.csv").open("w")
        try:
            if args.gpu == "nvidia":
                gpu = subprocess.Popen(
                    [
                        "nvidia-smi",
                        "--query-gpu=timestamp,pci.bus_id,utilization.gpu,utilization.encoder,power.draw",
                        "--format=csv,noheader,nounits",
                        "--loop=1",
                    ],
                    stdout=gpu_file,
                    stderr=subprocess.STDOUT,
                )
            elif args.gpu == "amd":

                def sample_amd():
                    writer = csv.writer(gpu_file)
                    writer.writerow(["unix_ms", "gpu_busy_percent"])
                    while not stop.wait(1):
                        try:
                            value = (
                                (args.amd_device / "gpu_busy_percent")
                                .read_text()
                                .strip()
                            )
                            writer.writerow([time.time_ns() // 1000000, value])
                            gpu_file.flush()
                        except OSError:
                            return

                amd_monitor = threading.Thread(target=sample_amd)
                amd_monitor.start()
            script = Path(__file__).with_name("benchmark-viewer.mjs")
            with (directory / "viewer.log").open("w") as log:
                result = subprocess.run(
                    [
                        "node",
                        str(script),
                        args.url,
                        str(args.warmup + args.seconds),
                        str(directory / "viewer.json"),
                        args.settings,
                        args.updates,
                    ],
                    stdout=log,
                    stderr=subprocess.STDOUT,
                    timeout=args.warmup + args.seconds + 120,
                )
            if result.returncode:
                raise RuntimeError(
                    f"Receiver failed; inspect {directory / 'viewer.log'}"
                )
        finally:
            stop.set()
            monitor.join()
            if gpu:
                gpu.terminate()
                try:
                    gpu.wait(timeout=5)
                except subprocess.TimeoutExpired:
                    gpu.kill()
                    gpu.wait()
            if args.gpu == "amd" and args.amd_device:
                amd_monitor.join()
            gpu_file.close()
    summary = summarize(directory, args.warmup)
    (directory / "summary.json").write_text(json.dumps(summary, indent=2))
    print(json.dumps(summary, indent=2))
    if args.require_picture and (summary["minimumPictureVariance"] or 0) < 16:
        raise RuntimeError(
            "Picture validation failed: the test pattern was black or uniform"
        )
    if summary["failure"]:
        raise RuntimeError(summary["failure"])


if __name__ == "__main__":
    main()
