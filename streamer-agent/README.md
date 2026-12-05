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

To configure capture, connection modes, and stream defaults/limits, copy
[streamer-agent.example.toml](streamer-agent.example.toml) to an ignored local
`streamer-agent.toml` and pass its path explicitly:

```sh
cargo run --release --locked --manifest-path streamer-agent/Cargo.toml -- --config streamer-agent/streamer-agent.toml
```

Without `--config`, the agent reads `streamer-agent.toml` beside the executable.
`--port 9000` overrides the configured port and enables direct connections.
Set `RUST_LOG=debug` for detailed logs.

## Features and limits

- Direct HTTP offer/answer signaling, one viewer at a time, live stream settings,
  and encoding statistics.
- Startup capability discovery, cached `/capabilities`, SSE lifecycle events,
  and ended-session records retained for 60 seconds.
- Keyboard, pointer, touch, and gamescope EIS input where the platform permits.
- Named PipeWire video/audio capture and the existing authenticated outbound
  [game-service WS/WSS signaling](docs/game-signaling.md) with session-end events.
- Native input devices use Kumori names; the EIS client identifies itself as
  `kumori-streamer-agent`.
- Existing game-service registration, telemetry variables, and container socket
  names remain supported until their launchers migrate.
- Direct clients follow configuration A's [protocol specification](../docs/configurations/A/README.md).
  Deploy the updated direct client and streamer agent together. Front-desk
  signaling is separate work.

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
Tokio workers. See [architecture](docs/architecture.md), [encoders](docs/encoders.md),
and [migration verification](docs/verification.md).
