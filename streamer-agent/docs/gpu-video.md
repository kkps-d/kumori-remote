# Linux GPU video

The agent prefers a verified DMA-BUF capture path when the capture GPU matches
an available hardware encoder. NVIDIA uses EGL/OpenGL preprocessing; VA-API
uses its matching VA postprocessor. Conversion and scaling write GPU surfaces,
avoiding raw-frame CPU readback/upload.

`KUMORI_LINUX_VIDEO_PATH` selects `auto` (default), `gpu`, or `cpu`:
- `auto`: probes capture and constrained-baseline H.264 output, retrying failed GPU preprocessing with system-memory preprocessing.
- `gpu`: requires the GPU path without CPU fallback.
- `cpu`: preserves hardware encoding while forcing CPU preprocessing.

The selected path and any fallback reason are logged at startup.

NVIDIA requires the GStreamer GL plugin and an EGL device matching the capture
GPU (a window-system default EGL display can select the wrong stack in a
headless container). Gamescope must negotiate exportable, single-plane DRM
modifiers in device-local memory; older linear-only builds terminate their
PipeWire node when GPU negotiation fails (force `cpu` or update Gamescope).
VA postprocessing and encoding must match the same DRM GPU.

Set `KUMORI_VIDEO_BENCHMARK_DIR` to a writable local directory to emit per-session
`frames.csv`, `counters.csv`, and `metadata.json` timing/buffer summaries
(disabled when unset).
