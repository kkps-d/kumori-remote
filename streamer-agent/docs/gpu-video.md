# Linux GPU video

The agent prefers a verified DMA-BUF capture path when the capture GPU matches
an available hardware encoder. NVIDIA uses EGL/OpenGL preprocessing; VA-API
uses its matching VA postprocessor. Conversion and scaling write GPU surfaces;
this avoids raw-frame CPU readback/upload rather than promising no GPU copies.

`KUMORI_LINUX_VIDEO_PATH` selects `auto` (default), `gpu`, or `cpu`. Automatic
selection checks actual capture and constrained-baseline H.264 output, then retries failed
GPU preprocessing with system-memory preprocessing. `gpu` requires the GPU
path; `cpu` preserves hardware encoding while forcing CPU preprocessing. The
selected path and fallback reason appear in the agent log.

NVIDIA requires the GStreamer GL plugin and an EGL device matching the capture
GPU. A window-system default EGL display can select a different graphics stack
in a headless container. The updated gamescope runtime negotiates exportable,
single-plane DRM modifiers and allocates DMA-BUF capture in device-local memory.
Use the updated gamescope runtime. Some older linear-only builds terminate their
PipeWire video node when GPU format negotiation fails; automatic mode retries CPU
preprocessing, but cannot recover a vanished producer. Force `cpu` before starting
such a runtime or update it. VA postprocessing and encoding must match the same DRM
GPU; a generic factory name alone is insufficient.

## Measure

Set `KUMORI_VIDEO_BENCHMARK_DIR` to a writable local directory before starting
the agent. Each session writes `frames.csv` and `metadata.json`. Timing probes
inspect buffer metadata without mapping pixels. The bounded timestamp history
accounts for frames discarded by frame-rate limiting. `counters.csv` samples
source, encoder-input and H.264 buffer counts once per second. Source buffers
not forwarded include intentional frame-rate limiting and are separate from
receiver decode drops. The summary’s `sourceMinusEncoderInputs` is a signed
window count difference, including in-flight boundary frames; it is not a drop
counter. Measurement is disabled
when the environment variable is absent.

Use `scripts/measure-video.py` against the running agent, supplying its PID or
container name and a fresh output directory. The receiver collects WebRTC stats,
checks decoded image variation and saves a screenshot; `--require-picture` is
appropriate for moving benchmark scenes. Agent/compositor CPU and RSS, GPU
samples, raw frame timings and a percentile summary remain local. See
[AMD testing](amd-testing.md) for a complete invocation and the
[NVIDIA results](gpu-video-results.md) for measured comparisons and reproduction commands.

Preprocessing is measured from source-pad buffer arrival to encoder-path input.
Encoding includes transfers within the encoder path, preserving the public
encoder timing boundary. Source-to-H.264 includes both stages. These are server
wall-clock intervals, not GPU kernel durations, producer capture latency or
input-to-display latency. Unmatched outputs and evicted timestamps are recorded;
a requested frame rate does not prove the source actually produced that rate.

## Verify NVIDIA transfers

For a short diagnostic run, build the optional glibc audit library with the CUDA
SDK headers (no CUDA runtime linking is needed):

```sh
cc -shared -fPIC -O2 -Wall -Wextra -Werror -I/usr/local/cuda/include \
  streamer-agent/scripts/trace-cuda-transfers.c -pthread -o .local/trace-cuda.so
LD_AUDIT="$PWD/.local/trace-cuda.so" KUMORI_CUDA_TRACE="$PWD/.local/cuda" \
  GST_DEBUG='glupload:6,nvencoder:6' KUMORI_LINUX_VIDEO_PATH=gpu \
  streamer-agent/target/release/streamer-agent --config .local/agent.toml
```

The trace writes `cuda.PID.csv`. CUDA memory types are 1 (host), 2 (device) and
3 (array). Inspect frame-sized transfers alongside `DirectDmabuf` import logs
and the benchmark's encoder-input allocator/caps. NVENC may copy NV12 planes
between GPU buffers; compressed output still reaches the CPU. An empty CUDA
trace proves nothing. Run the same check with `cpu` as a control. This helper
covers the listed CUDA copy entry points, not every possible driver transfer;
combine it with the producer's allocation and import trace. Disable auditing
and verbose GStreamer logs for performance measurements.
