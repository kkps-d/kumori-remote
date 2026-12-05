# Agent verification

Verified on 2026-12-05 using Rust 1.100.0, Linux x86_64, and GStreamer 1.28.2.
The migration results below describe the initial port; current protocol checks
are recorded separately.

## Source preservation

At the migration commit, all 35 tracked files from the predecessor's `agent/`
matched byte for byte after
`cargo fmt`, including Cargo.toml, Cargo.lock, configuration, platform code, and
tests. The source revision is
`1556286ac2c076008d6eec12112fa07a1e6874d0`. No build outputs or local configuration
were copied, and the predecessor checkout remains unchanged.

At the initial migration, the package and binary were named `agent`, and GNOME
state paths, input names, and EIS identity were preserved. Configuration A's
protocol implementation and the naming cleanup followed separately.

## Automated checks

- `cargo fmt --check` and Clippy with `--all-targets -- -D warnings` pass.
- `cargo test --locked --offline` passes all 89 regular tests. The two local
  Unix-socket tests required running outside the socket-restricted sandbox.
- All four opt-in GStreamer tests pass: encoder startup, live frame-rate/size
  changes, named audio source selection, and audio error isolation.
- `cargo build --release --locked --offline` produces the migrated executable.
- The existing client passes its 16 test files, production build, lint, and
  formatting checks. Its two existing Fast Refresh warnings and Vite chunk-size
  advisory remain unchanged.

## Synthetic PipeWire check

Ran the new release binary against a temporary software PipeWire video source
and served the migrated client's production build on loopback. Headless Chrome
used both the React viewer and the headless package.

- The React viewer decoded 640×360 H.264 video using x264.
- A settings PATCH returned 200 and changed the visible stream to 320×180 at
  15 FPS and 1000 kbps. Encoding counters advanced.
- A connection through the headless package received fresh decoded frames and
  replaced the original session, whose GET then returned 404.
- Closing the headless client deleted its session; the subsequent GET returned
  404. Chrome reported no runtime errors.
- The test source advertised variable-rate BGRx video to match the agent's named
  gamescope capture contract. Audio and EIS were intentionally unconfigured;
  the agent reported their unavailable reasons while video continued.

The test removed its publisher, agent, browser, and loopback server processes.
It did not change the desktop's capture permission or audio configuration.

## Native GNOME and GPU check

The restricted sandbox hides `/dev/dri` and `/dev/uinput`; the host has both.
Host validation confirmed GNOME Wayland, active PipeWire/portal services, an
RTX 5080 with driver 595.99.02, and an AMD Raphael GPU. NVENC and VA-API plugins
are installed, and the user has access to both render nodes and uinput.

Ran the migrated release binary outside the sandbox against the real GNOME
desktop, using the migrated React viewer and headless client in Chrome:

- After the user approved the initial portal request, the agent captured the
  2560×1440 monitor and streamed at 1280×720, 30 FPS, and 2000 kbps using NVENC.
- The capture GPU resolved to `0000:01:00.0`, matching the RTX 5080. NVENC and
  x264 were available; VA-API was correctly excluded because it did not match
  the selected capture GPU.
- Live settings changed the stream to 320×180, 15 FPS, and 1000 kbps. Switching
  NVENC → x264 → NVENC retained decoded video frames.
- The browser received Opus audio packets. The agent reported no audio or input
  unavailability, created all four uinput devices (keyboard, absolute pointer,
  relative mouse, and touchscreen). The client sent `releaseAll` over the open
  input channel. No typing, clicks, or physical touch gestures were tested.
- A replacement session reopened capture without another approval prompt.
  Repeating the check after restarting the agent also restored authorization
  without interaction. Replacement returned 404 for the old session, and client
  disconnect deleted the new session.
- Both runs completed without browser runtime errors, and their temporary
  agent, browser, and loopback server processes were stopped. The agent saved
  the refreshed portal restore token through its normal state path.

## Configuration A protocol verification

- Formatting, all-target Clippy, release build, 103 regular Rust tests, and the
  four opt-in GStreamer tests pass. Socket tests ran outside the sandbox.
- Focused tests cover partial/unknown capabilities, authorization expiry and
  cancellation, concurrent discovery, responsive cached lookups, all end reasons,
  first-reason retention, expiry, late SSE, CORS, ended-session HTTP statuses,
  and the game adapter's existing 404 behavior.
- The paired Chrome/GNOME/NVENC check discovered the 2560×1440 source before
  connection and released temporary uinput devices. Streams reused authorization,
  decoded H.264/Opus, accepted live size/FPS/bitrate and encoder changes, and
  released devices after disconnect and shutdown. Replacement delivered SSE,
  retained `replaced`, and displayed the reason in the React UI. Late SSE replayed
  the same event. Shutdown delivered `agentShutdown` and drained HTTP cleanly.
- A later GNOME rerun requested renewed consent. Leaving the dialog unanswered
  verified startup continued after 60 seconds and `/capabilities` retried for
  another 60 seconds, then returned partial JSON with unknown capture fields.
  That rerun did not complete video validation; the successful full run above
  used the existing authorization.
- A separate temporary PipeWire publisher verified `connectionLost` after the
  browser closed its peer without DELETE, and `captureFailed` after the publisher
  disappeared. Both reasons reached SSE and retained lookups; capture failure
  also reached the headless client's ended state. Unconfigured audio/EIS were
  reported unavailable, while unresolved GPU encoders remained unknown.
- Windows cross-target Clippy fetched the locked dependency but stopped because
  `x86_64-w64-mingw32-gcc` is not installed. Windows compilation/runtime validation
  remains pending.

## Native input, touch, audio, and AMD checks

Validated on 2026-12-05 using the updated Kumori release binary and client.
The existing `containerz/streamer:dev` image supplied gamescope 3.16.20 with its
EIS/cursor patches; the current Kumori binary replaced the image's agent through
a read-only bind mount. Only the AMD DRM devices were exposed to those containers.

| Check | Result |
| --- | --- |
| Native keyboard/pointer | GTK received actual key presses/releases, absolute and relative motion, clicks, and scrolling through GNOME/uinput. `releaseAll` and input-channel closure released held keys and mouse buttons. |
| Native multitouch | GTK received two independent injected contacts, movement after one lifted, and complete release/cancellation. |
| Physical touch client | The user's touch device delivered up to five simultaneous native contacts through the React viewer. One contact continued moving after the others lifted; all contacts ended at zero. |
| Gamescope EIS | Real keyboard, absolute/relative motion, clicks, scrolling, and held-key release passed, including input-channel closure and viewer replacement. |
| Audio | The browser decoded the container's named-sink Opus audio at approximately 439.45 Hz for a 440 Hz source. The sample had no packet loss or clipping; the user confirmed clean, evenly spaced tones. |
| AMD VA-API | Raphael (`0000:0d:00.0`) used `vah264enc`. Live changes to 854×480 at 30 FPS and reconnects passed. An animated Vulkan cube at 1280×720/60 FPS presented 363 frames in 6.059 seconds, with 59 distinct sampled frames, zero decoded-frame drops, and zero packet loss. |

Desktop input/touch used x264 in this run. NVENC's startup probe failed, and an
independent GStreamer probe reproduced the failure. `nvidia-smi` reported a
driver/library mismatch: loaded kernel module 595.99.02 versus NVML library
595.112. Running the predecessor's unchanged `pipeline::probe_encoder`
alongside Kumori's probe reproduced the same NVENC failure in both; x264 passed
in both. The mismatch affected both projects during that check; the reboot
resolved it, as verified below.

The tests closed the GTK target, native agent, browser processes, LAN viewer,
and both AMD containers. Both containers exited with status 0. Temporary files
and detailed results used `/tmp/kumori-platform-checks/` (cleared by the later
reboot); the validation ports 18080–18082 were closed afterward. These were short functional checks,
not prolonged load or network-impairment tests.

## NVIDIA recheck after reboot

On 2026-12-05, the loaded kernel driver, NVENC library, and NVML library all
reported 595.112.07, and `nvidia-smi` succeeded. The predecessor's unchanged
encoder probe and Kumori's probe both passed NVENC initialization.

A continuous live-source NVENC pipeline encoded 1280×720 at 30 FPS and 3000 kbps.
Parsing its output confirmed all 120 H.264 access units. The driver/library
mismatch is resolved; no agent code change was needed.

## Fatal NVIDIA mismatch diagnosis

The Linux agent now checks NVML before GStreamer startup, around encoder probes,
and after media failures. Only NVML's explicit driver/library mismatch result
triggers the fatal policy: a clear diagnosis on stderr and exit status 1.
Missing NVML, driver absence, permission errors, and other failures retain their
existing behavior.

Formatting, all-target Clippy, release build, 105 unit tests, one CLI integration
test, and four opt-in GStreamer tests pass. The CLI test loads a temporary NVML
shim to verify the real executable exits before opening capture or serving HTTP.
Additional release-binary checks simulated a mismatch appearing during a later
capability request and verified process-wide termination. Healthy NVML, unrelated
errors, and unavailable symbols passed their nonfatal checks; the real healthy
post-reboot host also passed.

## Kumori naming cleanup

The Rust package and binary are now `streamer-agent`; the default configuration
and example are `streamer-agent.toml` and `streamer-agent.example.toml`. Input
devices use Kumori names, and the EIS identity is `kumori-streamer-agent`.
GNOME restore tokens use only `kumori/streamer-agent/` under the state directory.
Predecessor tokens are neither read nor copied.

Formatting, Clippy, release build, 108 unit tests, one CLI integration test, and
four opt-in GStreamer tests pass. Tests cover the canonical token path without legacy fallback,
rejection of the removed configuration stub, and registration-only connections.
The client passes all 17 test files, production/type builds, lint, and formatting.
A paired PipeWire/Chrome check verified the renamed default config and client
exports, decoded video, live settings, SSE replacement, and disconnect retention.
Existing game-service variables, container endpoints, and launch URL parameters
remain compatible pending their launchers' migration.

## Remaining platform checks

Windows build and native runtime checks are deferred to the user. Native keyboard,
pointer, physical multitouch, gamescope EIS, audible audio, AMD VA-API, and the
post-reboot NVENC checks are complete.
