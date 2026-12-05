# Agent architecture

The agent is a Rust executable using GStreamer for capture, encoding, and
WebRTC. `main.rs` loads configuration, runs temporary capability discovery,
starts optional telemetry/game registration, and serves direct signaling.

## Modules

- `http.rs` exposes `/capabilities`, `/offer`, session control, SSE, and statistics.
- `capabilities.rs` owns the cached device snapshot and temporary discovery.
- `viewer_sessions.rs` coordinates discovery, one active viewer, and teardown.
- `session_lifecycle.rs` retains terminal reasons and watch notifications for SSE.
- `stream_session.rs` builds and controls a viewer's media pipeline.
- `platform/` owns Windows and Linux capture, encoder descriptions, and input.
- `input/` connects JSON data-channel messages to desktop or EIS injectors.
- `game_registration.rs` and `game_signaling.rs` retain the existing outbound
  game-service connection and request/reply protocol.
- `telemetry.rs` exports optional encoding counters through a local file.

A setup gate serializes temporary discovery and stream creation. A separate
teardown gate prevents a replacement or probe from opening devices before the
previous stream releases them. Snapshot and session-record locks stay short;
HTTP handlers move blocking discovery, setup, updates, and teardown off Tokio
workers.

Discovery releases its temporary capture and devices, retaining capabilities and
the portal restore token. Known values survive authorization timeouts. Streaming
refreshes the cache from actual capture and device observations.

Every termination records its first typed reason and publishes a watch value
before stopping capture or releasing input. Records contain no media resources,
and remain readable for 60 seconds. SSE replays the terminal value to late
subscribers without blocking teardown. Shutdown ends sessions before draining
HTTP connections. Settings changes still need no SDP renegotiation.

## Windows capture

Video uses `d3d11screencapturesrc`, H.264 encoding, RTP, and `webrtcbin`.
Audio uses WASAPI process loopback, excluding the agent's process tree, and Opus.
The audio source does not provide the pipeline clock, which prevents output
device changes from stalling video. Historical measurements are in the
[audio spike](spikes/audio.md).

## Linux capture

`platform/linux/nvidia.rs` checks NVML's explicit driver/library mismatch result
before GStreamer initialization, during encoder probes, and after media failures.
A confirmed mismatch prints a host-reboot diagnosis and terminates the process
with status 1. NVML is optional; missing libraries and unrelated NVML errors do
not trigger this policy.

Video comes from a portal-authorized or named PipeWire source. The processing
chain handles frame-rate limits and scaling downstream of capture. Reconfigure
events are filtered before they reach PipeWire so live settings changes do not
reopen GNOME capture. Audio uses the default sink monitor or an explicitly
configured named sink; named audio errors stay local so video/input can continue.

## Transport boundary

Direct HTTP follows configuration A's [protocol specification](../../docs/configurations/A/README.md).
Active session information shares the capability schema; ended sessions return a
small terminal record retained for 60 seconds. The outbound [game-service WebSocket](game-signaling.md)
pushes `sessionEnded` for sessions created through that connection, using the same
records and end reasons as SSE. Its `info` operation returns the same active or
terminal session information as HTTP.

The package and executable are `streamer-agent`, with `streamer-agent.toml` as
the default configuration. Kumori owns the input-device names and EIS identity.
GNOME authorization is read only from the Kumori state directory.
Existing game-service environment variables,
wire operations, and container endpoint names remain in use until those modules
are migrated.
