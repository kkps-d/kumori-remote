# Build agent archives

Build natively on Ubuntu 26.04 LTS x86-64 or Windows x86-64 with Rust MSVC. Install Git, Go 1.24 or newer, and the dependencies in [Linux setup](linux-setup.md) or [Windows setup](windows-setup.md). On Windows, use the configured GStreamer build environment.

Run the [agent checks](../README.md#development), then package from the repository root:

```sh
go run streamer-agent/scripts/package.go --version 0.1.0-alpha.1
```

The locked release build produces a Linux `.tar.gz` or Windows `.zip` under `streamer-agent/dist/`. To run the extracted binary, follow the [Linux](distribution-linux.md) or [Windows](distribution-windows.md) runtime instructions. Use the [shared release process](../../docs/releases.md) for acceptance checks.

When changing the Go packager, run:

```sh
go test streamer-agent/scripts/package.go streamer-agent/scripts/package_test.go
go vet streamer-agent/scripts/package.go streamer-agent/scripts/package_test.go
```
