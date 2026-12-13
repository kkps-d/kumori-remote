#!/usr/bin/env python3
"""Compare paired CASE-REPEAT/summary.json runs, retaining run variability."""

import argparse
import csv
import json
import math
from pathlib import Path
import statistics


def numeric_fields(value, prefix=""):
    fields = {}
    for key, child in value.items():
        name = f"{prefix}.{key}" if prefix else key
        if isinstance(child, dict):
            fields.update(numeric_fields(child, name))
        elif isinstance(child, (int, float)) and not isinstance(child, bool):
            if not math.isfinite(child):
                raise ValueError(f"Non-finite metric: {name}")
            fields[name] = child
    return fields


def distribution(values):
    return {
        "mean": statistics.mean(values),
        "sd": statistics.stdev(values) if len(values) > 1 else 0,
        "runs": values,
    }


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("cpu", type=Path)
    parser.add_argument("gpu", type=Path)
    parser.add_argument("--case", action="append", required=True)
    parser.add_argument("--runs", type=int, default=3)
    parser.add_argument("--output", type=Path, required=True)
    args = parser.parse_args()
    if args.runs < 2:
        parser.error("At least two pairs are required to report sample variability")
    results = {}
    for case in args.case:
        paths = {
            mode: [
                root / f"{case}-{repeat}" / "summary.json"
                for repeat in range(1, args.runs + 1)
            ]
            for mode, root in [("cpu", args.cpu), ("gpu", args.gpu)]
        }
        pairs = {}
        for mode, files in paths.items():
            pairs[mode] = []
            for file in files:
                value = json.loads(file.read_text())
                if value.get("failure") or value.get("durationSeconds", 0) <= 0:
                    raise ValueError(f"Invalid measurement: {file}")
                if value.get("minimumPictureVariance", 16) < 16:
                    raise ValueError(f"Black or uniform benchmark picture: {file}")
                pairs[mode].append(numeric_fields(value))
        common = set.intersection(
            *(set(run) for runs in pairs.values() for run in runs)
        )
        results[case] = {}
        for metric in sorted(common):
            cpu = [run[metric] for run in pairs["cpu"]]
            gpu = [run[metric] for run in pairs["gpu"]]
            delta = [new - old for old, new in zip(cpu, gpu)]
            percent = [
                100 * (new - old) / old for old, new in zip(cpu, gpu) if old != 0
            ]
            results[case][metric] = {
                "cpu": distribution(cpu),
                "gpu": distribution(gpu),
                "delta": distribution(delta),
                "percent": distribution(percent) if len(percent) == args.runs else None,
            }
    args.output.parent.mkdir(parents=True, exist_ok=True)
    args.output.write_text(json.dumps(results, indent=2) + "\n")
    with args.output.with_suffix(".csv").open("w") as file:
        writer = csv.writer(file)
        writer.writerow(
            [
                "case",
                "metric",
                "cpu_mean",
                "cpu_sd",
                "gpu_mean",
                "gpu_sd",
                "delta_mean",
                "delta_sd",
                "percent_mean",
                "percent_sd",
            ]
        )
        for case, metrics in results.items():
            for metric, values in metrics.items():
                row = [case, metric]
                for name in ["cpu", "gpu", "delta", "percent"]:
                    row += [
                        values[name][field] if values[name] else ""
                        for field in ["mean", "sd"]
                    ]
                writer.writerow(row)


if __name__ == "__main__":
    main()
