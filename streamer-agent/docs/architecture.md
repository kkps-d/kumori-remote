# Agent architecture

The agent is a Rust executable using GStreamer for capture, encoding, and
WebRTC. `main.rs` loads configuration, discovers encoders, starts optional
telemetry/game registration, and serves direct signaling.

## Modules

- `http.rs` exposes `/offer`, session GET/PATCH/DELETE, and encoding statistics.
- `viewer_sessions.rs` owns one active viewer; a replacement stops the old one.
- `stream_session.rs` builds and controls a viewer's media pipeline.
- `platform/` owns Windows and Linux capture, encoder descriptions, and input.
- `input/` connects JSON data-channel messages to desktop or EIS injectors.
- `game_registration.rs` and `game_signaling.rs` retain the existing outbound
  game-service connection and request/reply protocol.
- `telemetry.rs` exports optional encoding counters through a local file.

Capture belongs to a viewer session in this migration. GNOME uses its ScreenCast
portal, while named PipeWire capture uses configured dimensions. Session
teardown closes capture, stops the pipeline, and releases held input. Settings
updates run without SDP renegotiation.

## Windows capture

Video uses `d3d11screencapturesrc`, H.264 encoding, RTP, and `webrtcbin`.
Audio uses WASAPI process loopback, excluding the agent's process tree, and Opus.
The audio source does not provide the pipeline clock, which prevents output
device changes from stalling video. Historical measurements are in the
[audio spike](spikes/audio.md).

## Linux capture

Video comes from a portal-authorized or named PipeWire source. The processing
chain handles frame-rate limits and scaling downstream of capture. Reconfigure
events are filtered before they reach PipeWire so live settings changes do not
reopen GNOME capture. Audio uses the default sink monitor or an explicitly
configured named sink; named audio errors stay local so video/input can continue.

## Migration boundary

The runtime source and Cargo dependencies are copied unchanged from
`web-remote-desktop` commit `1556286ac2c076008d6eec12112fa07a1e6874d0`.
Package/binary name `agent`, input device names, EIS identity, and GNOME state
paths are retained for compatibility.

Configuration A's [protocol specification](../../docs/configurations/A/README.md)
describes the next implementation step. This migration keeps the previous direct
HTTP and game-service wire formats; it does not add `/capabilities`, SSE lifecycle
events, startup probing, or retained terminal session records.
