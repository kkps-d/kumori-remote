# Build agent archives

Build natively on **Ubuntu 26.04 LTS x86-64** or **Windows x86-64 with Rust MSVC**.
The packaging script rejects other hosts and toolchains. Install the native
build dependencies in [Linux setup](linux.md) or [Windows setup](windows.md),
Git, and Go 1.24 or newer. Go packaging uses only its standard library; there is
no Go module or third-party package dependency for this single-file command.
CI pins Rust 1.100.0, Go 1.27.4, and Windows GStreamer 1.28.9. Linux uses Ubuntu's
GStreamer packages and records their installed version.

Run the module's Cargo formatting, tests, and Clippy checks before packaging.
From the repository root on Linux or Windows:

```sh
go run streamer-agent/scripts/package.go --version 0.1.0-alpha.1
```

On Windows, use the GStreamer build environment described in Windows setup.

The command always runs a locked release build for the native target under
`streamer-agent/target/` and creates an archive under ignored `streamer-agent/dist/`:

| Platform                | Archive                                               |
| ----------------------- | ----------------------------------------------------- |
| Ubuntu 26.04 LTS x86-64 | `streamer-agent-<version>-ubuntu-26.04-x86_64.tar.gz` |
| Windows x86-64 MSVC     | `streamer-agent-<version>-windows-x86_64.zip`         |

Each archive contains one named directory with the executable, example TOML,
platform setup `README.md`, `KNOWN-ISSUES.md`, and `release.json`. Its adjacent
`.sha256` file hashes the whole archive. GStreamer, drivers, user settings, and
development files are excluded. The example remains named `.example.toml` so
the agent cannot silently load its capture overrides.

The metadata records the release label separately from Cargo's source version,
the Git commit and dirty status, target, Rust and Go versions, GStreamer version, and build
time. Use a clean checkout for distributable releases; local dirty builds are
allowed and identified. Rebuilding a label replaces its existing archive.
Byte-for-byte reproducibility is not promised. Format and check the packaging tool
from the repository root:

```sh
gofmt -w streamer-agent/scripts/package.go streamer-agent/scripts/package_test.go
go test streamer-agent/scripts/package.go streamer-agent/scripts/package_test.go
go vet streamer-agent/scripts/package.go streamer-agent/scripts/package_test.go
```

Tests cover platform/label guards, both archive formats, executable permissions,
and archive write errors. Cargo metadata supplies the source version without a
separate TOML parser. `PKG_CONFIG` is respected for custom GStreamer installations.

Extract and follow the [Linux](distribution-linux.md) or
[Windows](distribution-windows.md) distribution instructions. Test startup and
streaming from an extracted package on a machine without development headers.
Native Windows video/audio/input checks remain user-owned. See the shared
[release process](../../docs/releases.md) for the full acceptance checks.
