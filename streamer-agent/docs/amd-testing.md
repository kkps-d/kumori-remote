# AMD GPU video testing

Remaining AMD coverage is tracked in [WORK.md](../../WORK.md#linux-gpu-video).
The capture path is PipeWire DMA-BUF → VA postprocessing → NV12 VA surfaces →
VA H.264. Use the same machine, content, encoder, bitrate and browser for CPU/GPU
comparisons; `cpu` changes preprocessing, not the hardware encoder.

## Prepare

Follow [Linux setup](linux-setup.md), install `gstreamer1.0-gl` and the appropriate
Mesa VA driver, then build the release agent. Check that `gst-inspect-1.0` lists
`vapostproc` and `vah264enc` or their device-specific equivalents. For containers,
expose only the selected GPU's DRM card/render nodes and their device groups.
Build the updated streamer image before testing gamescope.

Identify the AMD render node with `vainfo --display drm --device /dev/dri/renderD128`
(adjust the path). The agent needs read/write access to that render node; the
gamescope runtime also needs the matching card node. Check their groups with
`ls -l /dev/dri` and the launching user's membership with `id`. Container runs
must expose those nodes with `--device` and preserve the required group access.

Install the viewer's development dependencies with `npm ci --prefix web-stream-client`.
The measurement receiver uses Playwright and an installed Chrome executable;
set `CHROME_BIN` if it is not `/usr/bin/google-chrome`.

## Run a pair

Use an existing agent TOML: omit `[capture]` for GNOME, or configure the native
PipeWire node dimensions for gamescope. Run from the repository root, with a
moving test scene visible. Use a fresh results directory for each trial.

```sh
agent_config=.local/streamer-agent.toml
run_dir="$PWD/.local/amd-cpu-1"
mkdir -p "$run_dir"
KUMORI_LINUX_VIDEO_PATH=cpu KUMORI_VIDEO_BENCHMARK_DIR="$run_dir" \
  streamer-agent/target/release/streamer-agent --config "$agent_config" >"$run_dir/agent.log" 2>&1 &
agent_pid=$!
python3 streamer-agent/scripts/measure-video.py \
  --agent-pid "$agent_pid" --gpu amd \
  --amd-device /sys/class/drm/card0/device \
  --output "$run_dir" --require-picture \
  --settings '{"encoder":"va","width":1920,"height":1080,"framerate":60,"bitrateKbps":25000}'
kill -TERM "$agent_pid"
wait "$agent_pid"
```

Replace the sysfs device and dimensions with those of the test machine. Supply
`--compositor-pid` for GNOME CPU sampling. For a running container, supply
`--container NAME` instead of `--agent-pid`; bind-mount `run_dir` and set
`KUMORI_VIDEO_BENCHMARK_DIR` to that mount inside the container.

Keep GNOME unlocked during capture; wrap a complete native benchmark batch with
`gnome-session-inhibit --inhibit idle --reason "Kumori capture benchmark" COMMAND`.
The inhibition ends with that command and does not change desktop settings.
For GNOME, record the actual monitor refresh rate and use the same mode within
each pair, then restore the original mode. Use a fullscreen GPU scene such as
`vkcube --width 2560 --height 1440` and keep the scene, desktop mode and viewer
unchanged within each pair. For gamescope, set the compositor's native source
size and refresh rate before launching the scene.

Verify delivered source and decoded rates before starting the matrix. A monitor
mode labelled 120 Hz does not guarantee 120 captured frames/s. On the NVIDIA
workstation, GNOME needed its normal fixed 240 Hz source mode to supply 120 fps;
use a mode that supplies the target and record it consistently for both paths.

Repeat with `KUMORI_LINUX_VIDEO_PATH=gpu` and a new `amd-gpu-1` directory.
A forced GPU run must succeed without fallback. Inspect `viewer.png` and each
session's `metadata.json`: capture must use `dmabuf`, encoder input must use
VA memory, and H.264 must be constrained-baseline. `summary.json`
contains timing percentiles and CPU usage; `gpu.csv` contains GPU busy samples.
No portable VA encoder-utilization counter is assumed.

Caps and allocator names are necessary checks. Also run a short separate GPU
capture with `LIBVA_TRACE="$PWD/.local/amd-va-trace"` and
`GST_DEBUG='pipewiresrc:5,va*:7'`. Check that DMA-BUF file descriptors, modifiers,
plane offsets and strides are imported as DRM PRIME surfaces and passed through
VA processing to the encoder. Look for raw-image readback or CPU image mapping
(`vaGetImage`, image-buffer mapping, or a copy fallback). Mapping command and
compressed-bitstream buffers is expected; distinguish those from raw frames.
Keep traces out of timed runs. If a layout fails import, forced GPU must fail
explicitly and automatic mode must retry CPU preprocessing with the same VA
encoder. Do not infer successful import from caps alone.

## Matrix and acceptance

- Run three CPU/GPU pairs, reversing order for the second pair. Defaults are
  10 seconds warm-up plus 30 seconds measured; use `--seconds 60` for game runs.
- Gamescope: native 1080p60, native 1080p120, native 4K60, 4K → 1080p60.
  GNOME: native resolution and downscale to 1080p, each at 60 and 120 fps where
  the source can produce that rate. Keep the desktop mode unchanged between pairs.
- Verify colors, aspect ratio, static-screen keepalive, resolution/frame-rate/bitrate
  changes, VA ↔ x264 switching, reconnects, audio/input continuity and shutdown.
  Repeat a real game scene, then stream for ten minutes per capture mode.
- Record one OpenArena demo in a temporary player home. Replay that same demo
  with `timedemo=0` and normal time scale at 1080p120 and 4K → 1080p60. Use three
  CPU/GPU pairs with 10 seconds warm-up and 60 seconds measured. Preserve the
  existing game installation and saves.
- Record driver/GStreamer versions and the workload. Report CPU as percent of
  one core, and timings as milliseconds. Source-to-H.264 timing begins at the
  PipeWire source pad; it excludes producer capture and viewer display latency.

Save each run as `CASE-REPEAT/` under separate CPU/GPU roots. After all three
pairs, generate JSON and CSV containing per-run values, means, sample SD and
paired absolute/percentage changes:

```sh
python3 streamer-agent/scripts/compare-video.py \
  .local/amd-cpu .local/amd-gpu \
  --case 1080-60 --case 1080-120 --case 4k-60 --case 4k-1080-60 \
  --output .local/amd-comparison.json
```

Use a separate comparison for the GNOME and game cases. Report mean ± sample
SD across runs; do not merge samples from different cases or include a failed
GPU run as a successful automatic fallback result.

| Capture / size / fps | CPU path CPU % | GPU path CPU % | Preprocess p95 CPU/GPU ms | Source→H.264 p95 CPU/GPU ms | Decoded fps CPU/GPU | Drops / visual issues |
| -------------------- | -------------- | -------------- | ------------------------- | --------------------------- | ------------------- | --------------------- |
|                      |                |                |                           |                             |                     |                       |

If GPU startup fails, retain the log and repeat with `auto` to confirm a working
CPU fallback. Do not count a fallback, black picture or x264 selection as a GPU
result. For negotiation diagnostics, use `GST_DEBUG='pipewiresrc:5,va*:6'` on a
short separate run, not during timing comparisons.
