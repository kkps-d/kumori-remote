# Streamer agent

Rust/GStreamer agent for Windows desktops, GNOME Wayland desktops, and named
PipeWire sources such as gamescope. It streams H.264 video and Opus audio to
the [web viewer](../web-stream-client/README.md) and injects browser input.

## Setup

Install Rust and the platform dependencies in [Linux setup](docs/linux.md) or
[Windows setup](docs/windows.md). From the repository root:

```sh
cargo run --release --locked --manifest-path streamer-agent/Cargo.toml
```

The binary is named `streamer-agent`. It listens on port 8080 by default. Run it in
the logged-in desktop session; GNOME asks for screen-sharing permission during
the startup capability check. Authorization times out after 60 seconds without
preventing startup; unresolved checks are retried when a client connects. Open
the HTTP viewer and enter the streamer agent's address.

For Ubuntu 26.04 LTS x86-64 and Windows x86-64 release archives, follow
[release packaging](docs/releases.md). GStreamer is installed separately.

To configure capture, connection modes, and stream defaults/limits, copy
[streamer-agent.example.toml](streamer-agent.example.toml) to an ignored local
`streamer-agent.toml` and pass its path explicitly:

```sh
cargo run --release --locked --manifest-path streamer-agent/Cargo.toml -- --config streamer-agent/streamer-agent.toml
```

## Configuration

Without `--config`, the agent reads `streamer-agent.toml` beside the executable.
If that file is absent, it uses the defaults below, with direct connections enabled.
In a settings file, omitting `[direct]` disables direct connections; game-service
registration must then be configured, or direct connections enabled with `--port`.
Omitting `[stream]` uses its defaults. Omitting `[capture]` uses desktop capture.
Unknown settings are rejected. The example TOML includes overrides, so its values
are not all defaults.

### Direct connections (`[direct]`)

| Option          | Default | Description                                                                                            |
| --------------- | ------- | ------------------------------------------------------------------------------------------------------ |
| `port`          | `8080`  | HTTP signaling port, 1–65535.                                                                          |
| `loopback_only` | `false` | Bind only to `127.0.0.1`; takes precedence over `bind_address`.                                        |
| `bind_address`  | Unset   | Bind to one IPv4 address. When unset and `loopback_only` is false, listen on all available interfaces. |

### Stream settings (`[stream]`)

| Option                 | Default | Description                                                                                             |
| ---------------------- | ------- | ------------------------------------------------------------------------------------------------------- |
| `max_res_w_px`         | Unset   | Maximum stream width in pixels, at least 64. Unset adds no width limit beyond the source and encoder.   |
| `max_res_h_px`         | Unset   | Maximum stream height in pixels, at least 64. Unset adds no height limit beyond the source and encoder. |
| `default_fps`          | `30`    | Initial frame rate, 1–`max_fps` frames per second.                                                      |
| `max_fps`              | `120`   | Maximum allowed frame rate, 1–120 frames per second.                                                    |
| `default_bitrate_kbps` | `8000`  | Initial video bitrate target, 500–`max_bitrate_kbps` kilobits per second.                               |
| `max_bitrate_kbps`     | `50000` | Maximum allowed video bitrate target, 500–50000 kilobits per second.                                    |

Streams start at the source resolution, scaled down with the same aspect ratio
when the configured bounding box or encoder requires it. Encoded dimensions must
be even. Lowering a maximum below its corresponding default also requires
lowering that default.

### Linux capture (`[capture]`)

This optional section selects a named BGRx PipeWire source instead of desktop
capture and is rejected on Windows. Required fields apply only when the section
is present. See [Linux setup](docs/linux.md) for session and input dependencies.

| Option                   | Default  | Description                                                                                                                                                                           |
| ------------------------ | -------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `pipewire_node`          | Required | Non-empty video source node name, such as `"gamescope"`, without surrounding whitespace or control characters.                                                                        |
| `width_px`               | Required | Native source width in pixels; an even integer of at least 64.                                                                                                                        |
| `height_px`              | Required | Native source height in pixels; an even integer of at least 64.                                                                                                                       |
| `eis_socket`             | Unset    | Gamescope EIS socket for keyboard and pointer input.                                                                                                                                  |
| `pipewire_cursor_socket` | Unset    | Patched-gamescope socket for viewer cursor requests and mouse state.                                                                                                                  |
| `gaming_mouse`           | `false`  | Enable Gaming mouse mode; requires both sockets and gamescope mouse-state support.                                                                                                    |
| `pipewire_audio_sink`    | Unset    | Audio sink whose monitor is captured; unset disables named-source audio. Start the node name with an ASCII letter or underscore, followed by ASCII letters, digits, `.`, `_`, or `-`. |

Socket values accept an absolute path or a filename resolved under
`XDG_RUNTIME_DIR`; relative paths containing directories are rejected.

### Command-line options

| Option            | Default                                     | Description                                                                                                                                    |
| ----------------- | ------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------- |
| `--config <path>` | `streamer-agent.toml` beside the executable | Read the specified TOML file; an explicitly supplied file must exist. Relative paths use the working directory.                                |
| `--port <port>`   | Settings file or `8080`                     | Override the HTTP signaling port, 1–65535, and enable direct connections even when `[direct]` is omitted. Other direct settings are preserved. |

Both `--name value` and `--name=value` forms are accepted; option names are
case-insensitive. Command-line overrides are applied before validation.

### Environment variables

| Variable                   | Default | Description                                                                        |
| -------------------------- | ------- | ---------------------------------------------------------------------------------- |
| `RUST_LOG`                 | `info`  | Log filter; use `debug` for detailed logs.                                         |
| `GAME_STREAM_AGENT_URL`    | Unset   | Outbound game-service signaling URL. Set together with `GAME_STREAM_LAUNCH_TOKEN`. |
| `GAME_STREAM_LAUNCH_TOKEN` | Unset   | 64-character hexadecimal bearer token for game-service registration.               |

See [game-service signaling](docs/game-signaling.md) for URL requirements and
registration behavior.

## Features and limits

- Direct HTTP offer/answer signaling, one viewer at a time, live stream settings,
  and encoding statistics.
- Startup capability discovery, cached `/capabilities`, SSE lifecycle events,
  and ended-session records retained for 60 seconds.
- Keyboard, pointer, touch, and gamescope EIS input where the platform permits.
- Named PipeWire video/audio capture and authenticated outbound
  [game-service WS/WSS signaling](docs/game-signaling.md) with session-end events.
- Direct clients follow configuration A's [protocol specification](../docs/configurations/A/README.md).
  Front-desk signaling is separate work.

A confirmed NVIDIA driver/library mismatch on Linux prints a specific diagnosis
and terminates the agent with exit status 1. Reboot the host after the driver
update, then restart the agent.

See [known issues](docs/known-issues.md) for platform and encoder limitations.

## Development

From the repository root:

```sh
cargo fmt --manifest-path streamer-agent/Cargo.toml
cargo fmt --check --manifest-path streamer-agent/Cargo.toml
cargo test --locked --manifest-path streamer-agent/Cargo.toml
cargo clippy --locked --manifest-path streamer-agent/Cargo.toml --all-targets -- -D warnings
cargo build --release --locked --manifest-path streamer-agent/Cargo.toml
```

The GStreamer runtime test is opt-in:

```sh
cargo test --locked --manifest-path streamer-agent/Cargo.toml changes_live_caps_with_a_frame_at_videorate_output -- --ignored
```

Keep platform-specific code under `src/platform/` and blocking pipeline work off
Tokio workers. See [architecture](docs/architecture.md) and [encoders](docs/encoders.md).
