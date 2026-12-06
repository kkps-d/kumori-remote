# Packaged streaming validation — 2026-12-06

Validated the extracted `0.1.0-alpha.1` Linux agent and static viewer on the
existing Ubuntu desktop. This was an existing-machine smoke test; runtime-only
installation and Windows validation remain separate work. No application source
changes were made. The four opt-in GStreamer tests were skipped at the user's request.

## Environment and artifacts

- Ubuntu 26.04.1 LTS x86-64, GNOME Wayland, PipeWire 1.6.2, GStreamer 1.28.2.
- NVIDIA GeForce RTX 5080, driver 595.112.07; Chrome 158.0.8127.88 via Playwright.
- Extracted archives into a fresh temporary directory, verified SHA-256 checksums,
  and ran the packaged executable and static files without rebuilding them.
- Agent used loopback port 18086, desktop capture, and a 1280×720 stream ceiling.
  The extracted viewer was served at `/` on loopback port 18087. Existing services
  on ports 8080 and 5173 were preserved.

| Archive                                                   | SHA-256                                                            |
| --------------------------------------------------------- | ------------------------------------------------------------------ |
| `streamer-agent-0.1.0-alpha.1-ubuntu-26.04-x86_64.tar.gz` | `a0b81764fb21f794b0f018aaec853b00946bae91535fe954a4529e480f1bf02f` |
| `web-stream-client-0.1.0-alpha.1-static.tar.gz`           | `44325778a96f31766555f1b2ff8f7f5659ce620aeabd4ee85f85f2c7e6830044` |

## Passed checks

| Check                      | Evidence                                                                                                                                                                                                                                         |
| -------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Real desktop video         | Captured the 2560×1440 GNOME desktop, decoded 1280×720 H.264 through the packaged viewer, and verified changing pixels from a temporary animated native GTK window. Initial sampling reported 30 FPS, zero lost video packets, and zero freezes. |
| Native input               | Viewer input reached the focused GTK target: correctly positioned pointer clicks, `kumorilive` keyboard text, wheel movement, and touchscreen-device taps.                                                                                       |
| Live settings              | UI controls changed to 854×480, 15 FPS, 4 Mbps, and x264; decoded video continued at 15 FPS. Switched back to NVENC, 1280×720, a 60 FPS ceiling, and 8 Mbps in the same session.                                                                 |
| Audio capture and decoding | Played a quiet 660 Hz WAV through PipeWire. Received Opus audio had a 656.25 Hz FFT peak and maximum RMS 0.0212. Recorded 71,162 bytes from the received audio track.                                                                            |
| Audible browser playback   | After disconnecting live sessions, replayed the received recording in Chromium. Playback completed and the user confirmed hearing it. Local live sessions started muted to avoid feedback.                                                       |
| Disconnect and reconnect   | Retained `userDisconnected` records and reconnected with saved stream settings. Two additional connect/disconnect cycles also passed.                                                                                                            |
| Replacement lifecycle      | A second viewer replaced the first; the first displayed the SSE-driven replacement notice and the agent retained `replaced`.                                                                                                                     |
| Held input release         | A held `z` key was released at the native target when the viewer disconnected.                                                                                                                                                                   |

Browser runtime checks reported no JavaScript errors in the successful runs.
The animated source updated at about 30 FPS, so selecting a 60 FPS ceiling does
not establish sustained 60 FPS performance. This check did not measure long-run
stability, audiovisual synchronization, LAN/WAN behavior, or TURN relaying.

## Observations and cleanup

The first connection attempt returned `No video from the capture pipeline`.
The temporary GTK logger was also repeatedly failing and was corrected and
restarted with its Cairo renderer. Subsequent repeated sessions streamed
successfully; the initial timeout's root cause was not conclusively isolated.

GStreamer diagnostic logs repeatedly reported RTCP running-time/empty-message
errors despite successful media delivery. Investigate those diagnostics before
claiming timing or long-running stability validation.

An initial audio-source command produced silence; using PipeWire's `pw-play`
with a generated WAV established the intended source signal and passed the
capture/decode/replay checks. A replacement-notice assertion initially used an
exact selector that omitted the UI's retry suffix; correcting the harness
selector verified the complete notice. These were test-harness corrections.

Closed test browser contexts, the temporary GTK window, packaged agent, and
static server after testing. Temporary evidence is under
`/tmp/kumori-release-live-rku56tju/`, including `result.json`, `agent.log`,
`input-events.jsonl`, and `received-audio.webm`; it is not a durable artifact.
