# Migration verification

Verified on 2026-12-05 using Rust 1.100.0, Linux x86_64, and GStreamer 1.28.2.

## Source preservation

All 35 tracked files from the predecessor's `agent/` match byte for byte after
`cargo fmt`, including Cargo.toml, Cargo.lock, configuration, platform code, and
tests. The source revision is
`1556286ac2c076008d6eec12112fa07a1e6874d0`. No build outputs or local configuration
were copied, and the predecessor checkout remains unchanged.

The package and binary remain named `agent`. Existing GNOME restore-token paths,
input device names, EIS identity, direct HTTP endpoints, and game-service WS/WSS
messages remain unchanged. Configuration A's protocol implementation is separate
work.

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

## Remaining platform checks

Windows cross-target Clippy could not run offline because the locked
`schannel 0.1.30` dependency is not cached. A Windows build and native runtime
check remain necessary. Actual keyboard/pointer interaction, physical touch,
real gamescope EIS, audible audio quality, and AMD VA-API streaming still need
dedicated checks. GNOME capture/authorization restoration, NVENC streaming, and
uinput device initialization have now been verified on the host.
