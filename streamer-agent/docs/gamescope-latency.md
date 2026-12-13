# Gamescope capture latency

Investigated on 2026-12-13 with the Linux GPU capture path. No implementation changes were made. Gamescope source changes and additional patches are outside the agreed scope of this latency work.

## Findings

The main source-side delay is presentation scheduling after an application's frame is already GPU-ready. Gamescope invokes `paint_pipewire` only on virtual vblank. The capture screenshot work itself averaged about 0.18–0.19 ms.

Measured time from the selected commit's GPU fence becoming ready to capture beginning:

| Workload                    | Source refresh | Mean      | Median    | p95       | Capture samples |
| --------------------------- | -------------- | --------- | --------- | --------- | --------------- |
| X11 timestamp scene         | 120 Hz         | 8.048 ms  | 8.054 ms  | 8.079 ms  | 2,400           |
| X11 timestamp scene         | 60 Hz          | 16.376 ms | 16.387 ms | 16.409 ms | 1,200           |
| Vulkan X11, FIFO            | 120 Hz         | 16.364 ms | 16.376 ms | 16.404 ms | 2,400           |
| Vulkan native Wayland, FIFO | 120 Hz         | 16.366 ms | 16.375 ms | 16.402 ms | 2,401           |
| Vulkan X11, mailbox         | 120 Hz         | 0.660 ms  | 0.096 ms  | 5.994 ms  | 2,400           |

### Capture scheduling

For the X11 scene, new commits arrived about 0.13 ms after Gamescope sent a Wayland frame callback. Their fences became ready about 0.28–0.29 ms after the preceding capture began. They missed that capture opportunity and waited for the next timer tick: 8.33 ms at 120 Hz or 16.67 ms at 60 Hz.

At 120 Hz, commit arrival to import averaged 0.097 ms, fence setup 0.014 ms, and the subsequent fence wait 0.070 ms. The selected image was available well before the next capture. Its 8.048 ms ready-to-capture interval was primarily scheduling time.

Capture handoff to the producer's PipeWire queue averaged about 0.011 ms. Separate same-buffer tracing measured producer queue to consumer dequeue around 0.03 ms. Neither the PipeWire buffer-pool capacity nor the GPU screenshot cost explains the refresh-sized wait.

### FIFO selection

Gamescope's done-commit handlers defer FIFO commits until an eligible vblank and accept at most one FIFO commit per window in that vblank. In both Vulkan FIFO workloads, one newer GPU-ready commit remained unaccepted at each measured capture.

GPU-ready to acceptance averaged about 16.34 ms at 120 Hz. Once accepted, capture began about 0.028 ms later. This queueing result applies to the tested FIFO workloads; do not add it to the X11 scene's separate 8.048 ms scheduling result.

Mailbox allowed fresher completed frames to reach capture, but the producer generated about 6,855 ready commits per second, versus about 120 in FIFO. That substantially changed the workload. It is diagnostic evidence about presentation policy, not an accepted fix or a recommendation to force mailbox for games.

## Method and limits

The tests used an RTX 5080, the existing Gamescope 3.16.20+ds runtime with repository patches, DMA-BUF GPU capture, and NVENC. Each successful workload had five seconds of warmup followed by twenty seconds of measurement.

A separate Gamescope build logged commit arrival, import, fence readiness, acceptance, capture submission/completion, and PipeWire handoff without changing scheduling or rendering logic. Its uninstrumented baseline had identical executable `.text` bytes to the installed runtime. The principal results use native timestamps and commit IDs, independently of browser display predictions. The existing agent and headless client kept the stream active; client-side latency is excluded.

These controlled workloads do not establish latency for every game or presentation mode. Logging can perturb timing slightly. Sparse decoded timestamp samples included a frame-correlation outlier, so fine scene-clock-to-commit attribution is not used for the central conclusions. Immediate presentation mode was unsupported and excluded. The existing Gamescope shutdown segmentation fault remains separate from these steady-state measurements.

Raw traces, launch commands, diagnostic source, binaries, and analysis scripts remain under ignored `.local/gamescope-latency/`; the earlier PipeWire/browser investigation is under `.local/e2e-delay-investigation/`. These local artifacts are not included in the repository.

## Follow-up boundary

Keep the game at 60 fps when evaluating a 120 Hz Gamescope source and a 60 fps stream. That independently capped configuration has **not** been measured: the existing scene comparisons changed producer pacing with source refresh. They do not establish its latency saving or CPU, GPU, and power overhead, and do not justify a blanket 120 Hz default.

If investigation resumes, compare Gamescope at 60/120 Hz while independently holding game rendering and encoded output at 60 fps. Measure source image age, actual producer/capture/encoded rates, CPU/GPU load, and power. Restrict prospective changes to supported runtime/game settings and Kumori-owned code; implementation remains deferred until requested.
