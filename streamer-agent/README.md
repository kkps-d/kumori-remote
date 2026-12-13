# Streamer agent

Rust/GStreamer agent for Windows desktops, GNOME Wayland desktops, and named
PipeWire sources such as gamescope. It streams H.264 video and Opus audio to
the [web viewer](../web-stream-client/README.md) and injects browser input.

## Setup

Install Rust and the platform dependencies in [Linux setup](docs/linux-setup.md) or
[Windows setup](docs/windows-setup.md). From the repository root:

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

Without `--config`, the agent looks for `streamer-agent.toml` beside the executable. If the file is absent, direct HTTP signaling is enabled on port 8080. If the file exists and omits `[direct]`, direct signaling is disabled. Configure [game-service registration](docs/game-signaling.md) in that case, or pass `--port` to enable direct signaling and override the port.

The example TOML includes stream overrides. When lowering a bitrate or frame-rate ceiling, keep the corresponding default within it. Omit `[capture]` for desktop capture. Named PipeWire capture is Linux-only and requires the source’s native dimensions.

Set `RUST_LOG=debug` for detailed diagnostics. See [known issues](docs/known-issues.md) for platform workarounds, [configuration A deployment](../docs/configurations/A/README.md) for a first connection, and the [direct client protocol](../docs/configurations/A/protocol.md) for integration.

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
Tokio workers. See [encoder selection and diagnostics](docs/encoders.md).
