# NVIDIA GPU capture results — 2026-12-12

GPU preprocessing avoids the raw-frame CPU round trip on the tested RTX 5080.
The paired tables report measured costs and throughput, with hardware encoding
kept enabled in CPU controls. AMD hardware validation remains pending.

## Method and limits

RTX 5080, NVIDIA 595.112.07, Ubuntu 26.04.1, GStreamer 1.28.2 and loopback Chrome.
Actual compositor capture of Vulkan `vkcube`; NVENC constrained-baseline H.264,
25,000 kbps and identical encoder settings on both paths. Synthetic cases use
three pairs in CPU/GPU, GPU/CPU, CPU/GPU order: 10 s warm-up plus 30 s measured.
OpenArena uses the same order and 10 s warm-up plus 60 s measured, replaying one
normal-speed spectator demo with three bots in a temporary player home.

GNOME uses a maximized composited XCB scene and a fixed 239.901 Hz desktop mode
for all output rates. The original CPU pipeline also underdelivered with 60/120 Hz
source modes; the normal 240 Hz mode supplies enough frames for 60/120 fps output.
Desktop mode and content remain identical within each CPU/GPU pair. The original
mode is restored after testing. Fullscreen GPU is checked separately for stability.

CPU is percent of one logical core; ± is sample SD across three runs. Changes are
means of paired absolute/percentage changes. Device utilization includes the
compositor and browser. Instrumentation is enabled equally in both paths;
verbose import/CUDA tracing runs separately. Raw results, exact launch commands,
JSON/CSV comparisons and demo remain under ignored `.local/gpu-video/`.

Server timing starts at source-pad arrival. Preprocessing ends at encoder-path
input; encoding includes transfers inside that path and retains the public timing
boundary. These wall-clock intervals exclude producer capture, network, decoding,
display and input latency. They are not GPU kernel durations. Source timestamp
age is not reported: Gamescope's header timestamp is -1 and the native portal's
producer-to-host clock mapping has not been verified.

The final tested release SHA-256 is `8a2931ff5b9f0585e7a116edd6a92a1280cd54c9f5100ddb413f040a1b192994`. Gamescope and game pairs use this release. GNOME pairs use
`688d913dd6bbbea2a52d5cdc653aa7d30473fdf091ab24f0aaa45292100bdbc3`;
later native changes affect startup clock configuration and failure EOS handling,
not steady-state pixel processing. Native stability and runtime recovery are
checked again with the final release.

## Gamescope pairs

| Case         | Agent CPU: CPU / GPU %       | Paired Δ points (%)    | Source→H.264 p95: CPU / GPU ms | Paired Δ ms (%)        |
| ------------ | ---------------------------- | ---------------------- | ------------------------------ | ---------------------- |
| 1080p60      | 27.90 ± 0.34 / 10.34 ± 0.21  | -17.56 ± 0.50 (-62.9%) | 5.58 ± 0.08 / 2.11 ± 0.09      | -3.47 ± 0.11 (-62.2%)  |
| 1080p120     | 51.89 ± 0.38 / 17.19 ± 0.09  | -34.70 ± 0.38 (-66.9%) | 5.49 ± 0.05 / 2.09 ± 0.01      | -3.40 ± 0.04 (-61.9%)  |
| 4K60         | 107.96 ± 0.50 / 13.95 ± 0.94 | -94.01 ± 0.59 (-87.1%) | 22.98 ± 0.21 / 6.16 ± 0.24     | -16.82 ± 0.44 (-73.2%) |
| 4K → 1080p60 | 98.98 ± 1.26 / 10.93 ± 0.22  | -88.05 ± 1.47 (-89.0%) | 18.16 ± 0.19 / 2.17 ± 0.09     | -15.99 ± 0.20 (-88.0%) |

| Case         | Compositor CPU: CPU / GPU % | Device busy: CPU / GPU %   | Encoded fps: CPU / GPU        | Decoded fps: CPU / GPU        |
| ------------ | --------------------------- | -------------------------- | ----------------------------- | ----------------------------- |
| 1080p60      | 23.42 ± 0.73 / 17.72 ± 0.91 | 7.79 ± 0.08 / 5.73 ± 0.17  | 60.00 ± 0.00 / 60.00 ± 0.00   | 59.97 ± 0.00 / 60.00 ± 0.00   |
| 1080p120     | 29.41 ± 0.43 / 17.74 ± 0.10 | 13.77 ± 0.42 / 9.33 ± 0.47 | 119.99 ± 0.02 / 120.00 ± 0.02 | 120.00 ± 0.00 / 120.01 ± 0.00 |
| 4K60         | 47.05 ± 2.90 / 19.82 ± 0.65 | 22.36 ± 1.41 / 7.80 ± 0.07 | 59.87 ± 0.15 / 59.99 ± 0.00   | 59.86 ± 0.17 / 59.99 ± 0.00   |
| 4K → 1080p60 | 38.80 ± 0.45 / 16.99 ± 0.11 | 19.62 ± 0.80 / 6.62 ± 0.20 | 60.00 ± 0.00 / 60.00 ± 0.00   | 59.99 ± 0.02 / 59.99 ± 0.02   |

Each stage cell is p50 / p95 / p99 in milliseconds. Values are means of per-run percentiles.

| Case         | Path | Preprocessing            | Encoding              | Source→H.264             |
| ------------ | ---- | ------------------------ | --------------------- | ------------------------ |
| 1080p60      | cpu  | 3.489 / 3.939 / 4.596    | 1.622 / 1.712 / 1.816 | 5.119 / 5.583 / 6.246    |
| 1080p60      | gpu  | 0.304 / 0.363 / 0.411    | 1.651 / 1.775 / 1.937 | 1.960 / 2.110 / 2.842    |
| 1080p120     | cpu  | 3.415 / 3.816 / 4.466    | 1.614 / 1.731 / 1.837 | 5.053 / 5.491 / 6.138    |
| 1080p120     | gpu  | 0.297 / 0.348 / 0.381    | 1.639 / 1.772 / 1.937 | 1.939 / 2.092 / 3.276    |
| 4K60         | cpu  | 15.666 / 16.484 / 17.686 | 6.303 / 6.883 / 7.375 | 21.979 / 22.980 / 24.262 |
| 4K60         | gpu  | 0.354 / 0.607 / 0.734    | 5.427 / 5.681 / 5.806 | 5.795 / 6.163 / 6.846    |
| 4K → 1080p60 | cpu  | 15.100 / 16.458 / 17.363 | 1.630 / 1.747 / 1.959 | 16.732 / 18.162 / 19.097 |
| 4K → 1080p60 | gpu  | 0.357 / 0.422 / 0.463    | 1.680 / 1.778 / 1.955 | 2.041 / 2.175 / 2.954    |

| Case         | Scene presented fps: CPU / GPU | Mean presentation interval ms: CPU / GPU |
| ------------ | ------------------------------ | ---------------------------------------- |
| 1080p60      | 60.00 ± 0.00 / 60.00 ± 0.00    | 16.67 ± 0.00 / 16.67 ± 0.00              |
| 1080p120     | 120.00 ± 0.00 / 120.00 ± 0.00  | 8.33 ± 0.00 / 8.33 ± 0.00                |
| 4K60         | 60.00 ± 0.00 / 60.00 ± 0.00    | 16.67 ± 0.00 / 16.67 ± 0.00              |
| 4K → 1080p60 | 60.00 ± 0.00 / 60.00 ± 0.00    | 16.67 ± 0.00 / 16.67 ± 0.00              |

## GNOME pairs

| Case             | Agent CPU: CPU / GPU %       | Paired Δ points (%)    | Source→H.264 p95: CPU / GPU ms | Paired Δ ms (%)       |
| ---------------- | ---------------------------- | ---------------------- | ------------------------------ | --------------------- |
| 1440p60          | 49.86 ± 0.37 / 12.52 ± 0.47  | -37.34 ± 0.60 (-74.9%) | 10.28 ± 0.32 / 3.33 ± 0.07     | -6.95 ± 0.33 (-67.6%) |
| 1440p120         | 91.64 ± 0.72 / 18.28 ± 0.82  | -73.36 ± 0.88 (-80.0%) | 9.97 ± 0.23 / 3.41 ± 0.04      | -6.56 ± 0.24 (-65.8%) |
| 1440p → 1080p60  | 61.27 ± 0.20 / 11.74 ± 0.57  | -49.53 ± 0.45 (-80.8%) | 11.21 ± 0.01 / 2.31 ± 0.19     | -8.90 ± 0.18 (-79.4%) |
| 1440p → 1080p120 | 108.56 ± 0.37 / 18.03 ± 0.41 | -90.53 ± 0.30 (-83.4%) | 10.60 ± 0.03 / 2.36 ± 0.11     | -8.23 ± 0.11 (-77.7%) |

| Case             | Compositor CPU: CPU / GPU % | Device busy: CPU / GPU %    | Encoded fps: CPU / GPU        | Decoded fps: CPU / GPU        |
| ---------------- | --------------------------- | --------------------------- | ----------------------------- | ----------------------------- |
| 1440p60          | 37.07 ± 0.30 / 17.92 ± 0.05 | 21.21 ± 0.14 / 12.40 ± 0.24 | 60.01 ± 0.02 / 60.00 ± 0.03   | 59.99 ± 0.00 / 60.00 ± 0.00   |
| 1440p120         | 38.50 ± 1.09 / 19.62 ± 3.57 | 22.83 ± 0.15 / 15.64 ± 1.02 | 120.01 ± 0.01 / 120.02 ± 0.02 | 119.99 ± 0.00 / 119.98 ± 0.01 |
| 1440p → 1080p60  | 36.77 ± 0.35 / 17.50 ± 0.17 | 20.47 ± 0.44 / 12.02 ± 0.05 | 60.01 ± 0.02 / 60.00 ± 0.03   | 60.00 ± 0.00 / 59.98 ± 0.04   |
| 1440p → 1080p120 | 33.71 ± 0.05 / 17.56 ± 0.07 | 18.83 ± 0.15 / 14.48 ± 0.17 | 113.40 ± 0.45 / 120.00 ± 0.04 | 113.41 ± 0.37 / 119.99 ± 0.02 |

Each stage cell is p50 / p95 / p99 in milliseconds. Values are means of per-run percentiles.

| Case             | Path | Preprocessing          | Encoding              | Source→H.264             |
| ---------------- | ---- | ---------------------- | --------------------- | ------------------------ |
| 1440p60          | cpu  | 6.594 / 7.353 / 8.056  | 2.801 / 3.093 / 3.245 | 9.461 / 10.284 / 11.046  |
| 1440p60          | gpu  | 0.329 / 0.392 / 0.447  | 2.642 / 2.982 / 3.099 | 2.982 / 3.331 / 3.992    |
| 1440p120         | cpu  | 6.588 / 7.129 / 7.907  | 2.754 / 3.029 / 3.195 | 9.364 / 9.969 / 10.761   |
| 1440p120         | gpu  | 0.335 / 0.413 / 0.504  | 2.731 / 3.044 / 3.348 | 3.075 / 3.407 / 4.125    |
| 1440p → 1080p60  | cpu  | 8.797 / 9.600 / 10.086 | 1.590 / 1.649 / 1.739 | 10.387 / 11.206 / 11.774 |
| 1440p → 1080p60  | gpu  | 0.351 / 0.411 / 0.471  | 1.756 / 1.928 / 2.028 | 2.113 / 2.310 / 2.751    |
| 1440p → 1080p120 | cpu  | 8.656 / 8.927 / 9.320  | 1.583 / 1.765 / 1.852 | 10.260 / 10.598 / 10.985 |
| 1440p → 1080p120 | gpu  | 0.345 / 0.425 / 0.557  | 1.666 / 1.995 / 2.091 | 2.021 / 2.363 / 2.994    |

## OpenArena pairs

| Case         | Agent CPU: CPU / GPU %       | Paired Δ points (%)    | Source→H.264 p95: CPU / GPU ms | Paired Δ ms (%)        |
| ------------ | ---------------------------- | ---------------------- | ------------------------------ | ---------------------- |
| 1080p120     | 52.87 ± 0.18 / 17.62 ± 0.18  | -35.25 ± 0.11 (-66.7%) | 5.60 ± 0.10 / 2.27 ± 0.06      | -3.33 ± 0.15 (-59.4%)  |
| 4K → 1080p60 | 101.10 ± 0.73 / 12.91 ± 0.03 | -88.20 ± 0.74 (-87.2%) | 18.06 ± 0.18 / 2.43 ± 0.04     | -15.63 ± 0.20 (-86.6%) |

| Case         | Compositor CPU: CPU / GPU % | Device busy: CPU / GPU %    | Encoded fps: CPU / GPU        | Decoded fps: CPU / GPU        |
| ------------ | --------------------------- | --------------------------- | ----------------------------- | ----------------------------- |
| 1080p120     | 20.23 ± 0.16 / 10.14 ± 0.42 | 15.23 ± 0.25 / 12.03 ± 0.45 | 120.01 ± 0.01 / 120.00 ± 0.01 | 119.99 ± 0.01 / 120.00 ± 0.00 |
| 4K → 1080p60 | 30.07 ± 0.48 / 8.93 ± 0.17  | 22.98 ± 0.16 / 9.64 ± 0.03  | 60.00 ± 0.00 / 60.00 ± 0.01   | 60.00 ± 0.00 / 60.00 ± 0.00   |

Each stage cell is p50 / p95 / p99 in milliseconds. Values are means of per-run percentiles.

| Case         | Path | Preprocessing            | Encoding              | Source→H.264             |
| ------------ | ---- | ------------------------ | --------------------- | ------------------------ |
| 1080p120     | cpu  | 3.447 / 3.906 / 4.607    | 1.643 / 1.773 / 1.881 | 5.120 / 5.599 / 6.325    |
| 1080p120     | gpu  | 0.297 / 0.367 / 0.416    | 1.687 / 1.949 / 2.136 | 1.998 / 2.271 / 3.116    |
| 4K → 1080p60 | cpu  | 15.167 / 16.338 / 17.541 | 1.679 / 1.805 / 1.912 | 16.851 / 18.059 / 19.237 |
| 4K → 1080p60 | gpu  | 0.359 / 0.431 / 0.489    | 1.750 / 2.037 / 2.419 | 2.118 / 2.426 / 3.216    |

| Case         | Scene presented fps: CPU / GPU | Mean presentation interval ms: CPU / GPU |
| ------------ | ------------------------------ | ---------------------------------------- |
| 1080p120     | 120.00 ± 0.00 / 120.00 ± 0.00  | 8.33 ± 0.00 / 8.33 ± 0.00                |
| 4K → 1080p60 | 60.00 ± 0.00 / 60.00 ± 0.00    | 16.67 ± 0.00 / 16.67 ± 0.00              |

## Unchanged preimplementation control

Captured before changing pipeline behavior, revision
`845096b7f33d73f8cea86dca31213f39c842e29c`. These historical CPU controls are
separate from the pairs above, which isolate preprocessing in the updated runtime.

| Case         | Agent CPU %   | Source→H.264 p95 ms | Decoded fps   |
| ------------ | ------------- | ------------------- | ------------- |
| 1080p60      | 28.02 ± 0.52  | 5.52 ± 0.04         | 59.98 ± 0.01  |
| 1080p120     | 53.13 ± 1.60  | 6.20 ± 1.15         | 120.00 ± 0.01 |
| 4K60         | 108.65 ± 0.20 | 23.53 ± 0.47        | 59.21 ± 0.42  |
| 4K → 1080p60 | 102.00 ± 0.87 | 18.94 ± 0.93        | 59.52 ± 0.77  |

OpenArena demo SHA-256: `170ac054fcf0c5920faa242270715e13c02fd29a9ad5cb2f8cb263b73f8b1d65`.

## Memory and continuity evidence

- Gamescope source buffers are DMA-BUF with NVIDIA modifier
  `XR24:0x0300000000606012`; the final release supplies two NV12 GLMemoryPBO
  planes to NVENC. GNOME imports `AR24:0x0300000000e08014` into the same GPU path.
  Both produce visible pictures, independently of synthetic caps-only tests.
- Separate final-release `DirectDmabuf` import and CUDA audit traces corroborate
  GPU import: 522 successful device→device plane transfers (261 each for Y/UV),
  with no observed host transfer through the audited copy functions. The CPU
  control observed 506 host→array transfers and 14 startup array→host transfers.
  Both use the actual named capture source; native portal import was verified
  separately. GPU copies remain; the raw-frame CPU round trip is avoided. The
  audit covers listed CUDA copy functions, not every driver-internal operation.
- All 60 synthetic/game runs have zero receiver drops. Source buffers intentionally
  discarded by frame-rate limiting and bounded timestamp-history evictions are
  separate from decode drops. Signed source/input counter differences can also
  straddle in-flight frames. Full counters are preserved per run; no missing
  producer frame is inferred from caps or a counter-window difference.
- Both backends passed static-screen keepalive, primary-color/black/white checks,
  and resizing. CPU/GPU decoded color samples differ by at most four RGB levels
  in the checked reference points; lossy H.264 is not pixel-exact. Planned 16:9
  sizes retain aspect ratio; custom 4:3 resizing retains existing CPU behavior.
- Actual delivered keyboard/pointer events, release of a held key on disconnect,
  reconnects and decoded audio sample/energy progression pass on both backends.
  Audio and input continue through NVENC↔x264, resolution, bitrate and frame-rate
  changes. A separate moving Gamescope check returns from 60 to 120 decoded fps.
- Injected live GL preprocessing errors recover exactly once to CPU preprocessing
  with the same NVENC encoder in `auto`, for Gamescope and GNOME. Forced `gpu`
  fails explicitly. Missing GL plugins, invalid override values, ambiguous GPU
  identity and incompatible old producer layouts were checked. Existing encoder
  fallback rules remain in effect.

The normal-speed OpenArena replay averaged 120/60 presented fps on both paths.
Across all twelve samples, no unique-commit presentation interval exceeded
16.7 ms at 120 fps or 33.4 ms at 60 fps. This workload shows no repeatable GPU
throughput or pacing regression; its full interval histograms are retained.

## Stability and remaining limits

Final-release GNOME fullscreen GPU streaming passed 600.002 measured seconds
following warm-up: 120.00 encoded/decoded fps, zero receiver drops, 72,000 timing
samples, no unmatched outputs or discarded timing samples. Preprocessing
p50/p95/p99 is 0.355/0.445/0.493 ms; encoding 2.667/2.926/3.166 ms; total
3.055/3.330/4.172 ms. Mean agent/compositor CPU is 18.80%/18.40%, GPU busy 13.45%.
Agent RSS stays around 420 MiB. Audio packets and the input channel remain active;
decoded audio and delivered input were verified separately in continuity tests.
The desktop mode is restored and temporary idle inhibition is released.

The rebuilt-image Gamescope 4K60 GPU stream passed 600.005 measured seconds:
59.98 encoded/decoded fps, zero receiver drops, 35,987 timing samples and no
unmatched outputs or discarded timing samples. Preprocessing p50/p95/p99 is
0.332/0.431/0.949 ms; encoding 5.430/5.680/5.912 ms; total 5.766/6.119/6.914 ms.
Mean agent/compositor CPU is 12.99%/2.14%, GPU busy 7.99%, agent RSS 517.48 MiB.
The scene remains animated and its unique-commit intervals stay below 20 ms.
Audio packets and input stay active; the agent exits with status 0. The image's
embedded agent SHA-256 is
`842168f709ce84c12edd35d1c3eb3cd0b7730bd4288847d9580f0b635c81395f`;
it is a separate container build from the host artifact above. No repeatable
latency, throughput or game-pacing regression appeared in the checked workloads.

Some old linear-only Gamescope producers terminate their PipeWire node when GPU
negotiation fails. Automatic mode attempts CPU retry but cannot recover a vanished
producer: use the updated runtime or force `cpu` before startup. The updated
producer deliberately exports only supported single-plane modifiers; consumer
plane/stride metadata is retained by GStreamer.

The pre-existing Gamescope shutdown segmentation fault also occurs with CPU
capture and after normal game exit. Agent teardown passes; clean compositor exit
is not claimed. [AMD hardware validation](amd-testing.md) and native Windows
runtime/build acceptance remain pending on their respective machines.

## Reproduce

Follow [Linux setup](linux-setup.md), install receiver dependencies with
`npm ci --prefix web-stream-client`, and build temporary images:

```sh
docker build -t kumori/display:gpu-dev container-repository/images/display
docker build --build-context streamer=./streamer-agent \
  --build-arg DISPLAY_IMAGE=kumori/display:gpu-dev \
  -t kumori/streamer:gpu-dev container-repository/images/streamer
cargo build --release --locked --manifest-path streamer-agent/Cargo.toml
```

Freeze the same binary for both paths. Run each case sequentially, alternating
pair order. The helper saves exact commands and measurements in a fresh directory;
NVIDIA CDI and 512 MiB shared memory are used. A 64 MiB container limit caused
SIGBUS in the 4K CPU control and is unsuitable for these comparisons.

```sh
while read -r case sw sh fps ow oh; do
  for repeat in 1 2 3; do
    paths='cpu gpu'
    if [ "$repeat" = 2 ]; then paths='gpu cpu'; fi
    for path in $paths; do
      python3 streamer-agent/scripts/benchmark-container.py \
        --image kumori/streamer:gpu-dev \
        --binary streamer-agent/target/release/streamer-agent \
        --path "$path" --width "$sw" --height "$sh" --fps "$fps" \
        --output-width "$ow" --output-height "$oh" \
        --output ".local/repeat-$path/$case-$repeat"
    done
  done
done <<'CASES'
1080-60 1920 1080 60 1920 1080
1080-120 1920 1080 120 1920 1080
4k-60 3840 2160 60 3840 2160
4k-1080-60 3840 2160 60 1920 1080
CASES
python3 streamer-agent/scripts/compare-video.py \
  .local/repeat-cpu .local/repeat-gpu \
  --case 1080-60 --case 1080-120 --case 4k-60 --case 4k-1080-60 \
  --output .local/repeat-comparison.json
```

For GNOME use the [native measurement command](amd-testing.md#run-a-pair),
substituting `--gpu nvidia` and encoder `nvenc` for the AMD arguments. Supply
`--compositor-pid`, hold a temporary idle inhibitor, and use the same desktop mode
and maximized scene within every pair. On this workstation the fixed 239.901 Hz
source mode supplies the required rates. Record actual source/output fps; restore
the original desktop mode afterward. Test 2560×1440 and downscaled 1920×1080 at
60/120 fps, with the same three-pair order.

For OpenArena reuse the existing local assets without changing their image or
player data. This workstation used the following temporary image:

```sh
cat > .local/OpenArena.benchmark.Dockerfile <<'DOCKERFILE'
FROM containerz/openarena:dev AS assets
FROM kumori/streamer:gpu-dev
USER root
COPY --from=assets /usr/lib/ioquake3/ /usr/lib/ioquake3/
COPY --from=assets /usr/lib/openarena/ /usr/lib/openarena/
COPY --from=assets /usr/share/games/openarena/ /usr/share/games/openarena/
COPY --from=assets /usr/games/openarena /usr/games/openarena
COPY --from=assets /usr/lib/x86_64-linux-gnu/libopusfile.so.0* /usr/lib/x86_64-linux-gnu/
DOCKERFILE
docker build -f .local/OpenArena.benchmark.Dockerfile \
  -t kumori/openarena:gpu-benchmark .local
```

Use that image with the same benchmark helper. Bind separate player data and
copy the recorded demo into
`/measure/player/baseoa/demos`, and pass this launch command after `--` to
`benchmark-container.py` (substitute source width/height/fps):

```sh
env SDL_VIDEODRIVER=x11 SDL_AUDIODRIVER=pulseaudio \
  /usr/games/openarena +set fs_homepath /measure/player +set s_useOpenAL 0 \
  +set r_mode -1 +set r_customwidth 1920 +set r_customheight 1080 \
  +set r_fullscreen 1 +set r_swapInterval 1 +set com_maxfps 120 \
  +set cl_motd 0 +set timescale 1 +set timedemo 0 +demo kumori-benchmark
```

Use `--seconds 60`, with the same demo at normal speed, for three pairs at
1080p120 and 4K→1080p60. Preserve the original installation and saves. For each
GPU stability check use `--seconds 600`. Keep verbose transfer tracing separate
from timing samples; see [NVIDIA transfer verification](gpu-video.md#verify-nvidia-transfers).
Scene pacing counts unique focused-window commits observed by Gamescope. Rates
use the producer snapshot’s `lastFrameMs` interval, avoiding delayed/stale
collector-read boundaries; interval histograms use presentation timestamps. This
is not input-to-display latency. Raw cumulative interval histograms remain available.

Raw workstation datasets are `baseline-gamescope`, `final-paired-{cpu,gpu}`,
`gnome-paired-source240-{cpu,gpu}`, `openarena-final-{cpu,gpu}`, their comparison
JSON/CSV files, `gnome-stability-final-gpu`, `gamescope-stability-final`, and
`transfers-final-{cpu,gpu}` under
`.local/gpu-video/`. Interrupted, black-picture and resource-failed diagnostics
are excluded. Native matrix artifact differences are disclosed above.

## Verification

Formatting, 118 Rust unit tests plus one NVIDIA mismatch integration test,
all-target Linux Clippy with warnings denied, release build and affected display
and streamer image builds pass. The temporary OpenArena image also builds.
All six ignored runtime checks pass separately, covering named-audio isolation,
CPU baseline H.264/live caps, missing GL plugins and GL scaler resizing. Five Python measurement/comparison regressions and
JavaScript syntax checks pass. Windows-target `cargo check` passes with an existing
unused-variable warning using host GStreamer metadata; this is not a native
Windows runtime or linked release-build check. No AMD hardware result is claimed.
