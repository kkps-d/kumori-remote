# Run the Linux streamer agent

This archive targets **Ubuntu 26.04 LTS x86-64**. GStreamer and GPU drivers are
installed separately; older Ubuntu releases and other distributions are unverified.
Rust, Cargo, and development headers are not needed to run the binary.

Install the runtime packages:

```sh
sudo apt install gstreamer1.0-tools gstreamer1.0-plugins-base \
  gstreamer1.0-plugins-good gstreamer1.0-plugins-bad \
  gstreamer1.0-plugins-ugly gstreamer1.0-nice gstreamer1.0-pipewire gstreamer1.0-gl
```

Run `./streamer-agent` in a logged-in GNOME Wayland desktop terminal. Approve
GNOME's screen-sharing dialog. An SSH session alone is insufficient. The agent
listens on port 8080 by default; connect from a separately hosted Kumori viewer
over HTTP on a trusted LAN or VPN. Signaling and WebRTC UDP traffic must be
reachable. This direct connection does not provide authentication or TLS.

The agent reads `streamer-agent.toml` beside the executable when present. To
customize it, copy `streamer-agent.example.toml` to `streamer-agent.toml`, adjust
the settings, and run:

```sh
./streamer-agent --config ./streamer-agent.toml
```

The example includes stream overrides and commented named PipeWire capture
settings. Leave `[capture]` commented to use the desktop. Without a settings file, desktop capture
and direct connections use their defaults. The example file is never loaded
automatically.

Keyboard, mouse, and touch require write access to `/dev/uinput` under the
host's device-access policy. Broad membership in the `input` group also grants
access to other input devices. Without permission, video can work without input.
Hardware encoding requires matching GPU drivers, device access, and GStreamer
plugins; software x264 is the fallback. Gamescope capture also needs its
PipeWire session, optional EIS sockets with `libei1` 1.4 or later, and a configured
audio sink.

`release.json` records the release label, source version/commit, dirty working-tree
status, and build dependencies. See `KNOWN-ISSUES.md` for platform limitations.
Before extracting the archive, verify its adjacent checksum file:

```sh
sha256sum -c streamer-agent-<version>-ubuntu-26.04-x86_64.tar.gz.sha256
```
