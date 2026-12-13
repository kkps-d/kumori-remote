"""Regression checks for benchmark windowing and GPU counter parsing."""

import csv
from datetime import datetime
import importlib.util
import json
import subprocess
import sys
from pathlib import Path
import tempfile
import unittest

spec = importlib.util.spec_from_file_location(
    "measure_video", Path(__file__).with_name("measure-video.py")
)
measure = importlib.util.module_from_spec(spec)
spec.loader.exec_module(measure)


class SummaryTests(unittest.TestCase):
    def test_pacing_uses_producer_time_when_snapshot_polling_is_delayed(self):
        with tempfile.TemporaryDirectory() as temporary:
            directory = Path(temporary)
            rows = [
                {
                    "unix_ms": 2000,
                    "lastFrameMs": 1000,
                    "presented": 120,
                    "intervals": 119,
                    "sumNanoseconds": 991666667,
                    "buckets": [0] * 13,
                },
                {
                    "unix_ms": 5000,
                    "lastFrameMs": 3000,
                    "presented": 360,
                    "intervals": 359,
                    "sumNanoseconds": 2991666667,
                    "buckets": [0, 0] + [240] * 11,
                },
            ]
            path = directory / "pacing.jsonl"
            path.write_text("\n".join(json.dumps(row) for row in rows))
            result = measure.game_pacing(directory, 2000, 5000)
            self.assertEqual(result["presentedFps"], 120)
            self.assertAlmostEqual(result["meanPresentationIntervalMs"], 1000 / 120)
            rows[-1]["lastFrameMs"] = rows[0]["lastFrameMs"]
            path.write_text("\n".join(json.dumps(row) for row in rows))
            self.assertEqual(measure.game_pacing(directory, 2000, 5000), {})

    def test_warmup_is_excluded_from_timings_cpu_and_receiver_deltas(self):
        with tempfile.TemporaryDirectory() as temporary:
            directory = Path(temporary)
            samples = [
                {
                    "time": second * 1000,
                    "framesDecoded": second * 10,
                    "framesDropped": int(second == 5),
                    "agent": {"framesEncoded": second * 10},
                    "inputState": "open",
                    "audio": {"packetsReceived": second * 100},
                    "image": {"variance": 100},
                }
                for second in range(1, 6)
            ]
            (directory / "viewer.json").write_text(json.dumps({"samples": samples}))
            session = directory / "session"
            session.mkdir()
            (session / "frames.csv").write_text(
                "unix_ms,preprocessing_ms,encoding_ms,source_to_h264_ms\n"
                "1000,999,999,999\n2500,1,2,3\n3500,2,3,5\n4500,3,4,7\n"
            )
            (directory / "cpu.csv").write_text(
                "unix_ms,process,cpu_percent,rss_mib\n"
                "1000,streamer-agent,999,999\n"
                "2500,streamer-agent,20,100\n3500,streamer-agent,40,100\n"
                "4500,streamer-agent,60,100\n"
            )
            (directory / "gpu.csv").write_text(
                "unix_ms,gpu_busy_percent\n1000,99\n2500,10\n3500,20\n4500,30\n"
            )
            (session / "counters.csv").write_text(
                "unix_ms,source_buffers,encoder_inputs,h264_frames,unmatched_outputs,evicted_timestamps,discarded_samples\n"
                "2000,100,50,50,0,1,0\n5000,460,230,230,0,2,0\n"
            )
            result = measure.summarize(directory, 2)
            self.assertEqual(result["durationSeconds"], 3)
            self.assertEqual(result["decodedFps"], 10)
            self.assertEqual(result["encodedFps"], 10)
            self.assertEqual(result["receiverDroppedFrames"], 1)
            self.assertEqual(result["audioPacketsReceived"], 300)
            self.assertEqual(result["timings"]["preprocessing_ms"]["p50"], 2)
            self.assertEqual(result["timings"]["preprocessing_ms"]["samples"], 3)
            self.assertEqual(
                result["processes"]["streamer-agent"]["meanCpuPercent"], 40
            )
            self.assertEqual(result["gpu"]["amd"]["meanGpuPercent"], 20)
            self.assertEqual(result["sourceCounters"]["sourceBuffersPerSecond"], 120)
            self.assertEqual(result["sourceCounters"]["encoderInputsPerSecond"], 60)
            self.assertEqual(result["sourceCounters"]["evicted_timestamps"], 1)

    def test_nvidia_rows_use_the_sample_window_and_ignore_unavailable_counters(self):
        with tempfile.TemporaryDirectory() as temporary:
            directory = Path(temporary)
            with (directory / "gpu.csv").open("w") as file:
                writer = csv.writer(file)
                for second, utilization in [(1, 99), (3, 10), (4, 20)]:
                    writer.writerow(
                        [
                            datetime.fromtimestamp(second).strftime(
                                "%Y/%m/%d %H:%M:%S.%f"
                            ),
                            "00000000:01:00.0",
                            utilization,
                            4,
                            50,
                        ]
                    )
                writer.writerow(["GPU counters unavailable"])
            result = measure.gpu_summary(directory, 2000, 5000)
            self.assertEqual(result["00000000:01:00.0"]["meanGpuPercent"], 15)
            self.assertEqual(result["00000000:01:00.0"]["meanEncoderPercent"], 4)

    def test_comparison_keeps_pairs_and_handles_zero_baselines(self):
        with tempfile.TemporaryDirectory() as temporary:
            root = Path(temporary)
            for mode, values in [("cpu", [10, 20, 30]), ("gpu", [20, 10, 30])]:
                for repeat, value in enumerate(values, 1):
                    run = root / mode / f"scene-{repeat}"
                    run.mkdir(parents=True)
                    (run / "summary.json").write_text(
                        json.dumps(
                            {
                                "durationSeconds": 30,
                                "failure": None,
                                "metric": value,
                                "zero": 0,
                            }
                        )
                    )
            output = root / "comparison.json"
            subprocess.run(
                [
                    sys.executable,
                    str(Path(__file__).with_name("compare-video.py")),
                    str(root / "cpu"),
                    str(root / "gpu"),
                    "--case",
                    "scene",
                    "--output",
                    str(output),
                ],
                check=True,
            )
            result = json.loads(output.read_text())["scene"]
            self.assertEqual(result["metric"]["delta"]["runs"], [10, -10, 0])
            self.assertEqual(result["metric"]["delta"]["mean"], 0)
            self.assertAlmostEqual(result["metric"]["percent"]["mean"], 50 / 3)
            self.assertEqual(result["metric"]["delta"]["sd"], 10)
            self.assertIsNone(result["zero"]["percent"])
            self.assertTrue(output.with_suffix(".csv").exists())

    def test_an_incomplete_receiver_run_is_not_a_valid_measurement(self):
        with tempfile.TemporaryDirectory() as temporary:
            directory = Path(temporary)
            (directory / "viewer.json").write_text('{"samples": []}')
            with self.assertRaisesRegex(RuntimeError, "measurement interval"):
                measure.summarize(directory, 10)


if __name__ == "__main__":
    unittest.main()
