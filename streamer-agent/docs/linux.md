# Linux setup

Use a logged-in GNOME Wayland session with PipeWire, or the PipeWire session of
a gamescope compositor. Native desktop and device checks need that session;
an SSH shell alone is insufficient. The predecessor was tested on Ubuntu 26.04
with GStreamer 1.28.2.

## Dependencies

Install Rust with Cargo, plus the native build and runtime packages:

```sh
sudo apt install build-essential pkg-config \
  libgstreamer1.0-dev libgstreamer-plugins-base1.0-dev libgstreamer-plugins-bad1.0-dev \
  gstreamer1.0-tools gstreamer1.0-plugins-base gstreamer1.0-plugins-good \
  gstreamer1.0-plugins-bad gstreamer1.0-plugins-ugly gstreamer1.0-nice \
  gstreamer1.0-pipewire
```

The agent needs `webrtcbin`, `nicesrc`, `dtlssrtpenc`, `h264parse`, `rtph264pay`,
`opusenc`, `rtpopuspay`, `capssetter`, `x264enc`, and `pipewiresrc`. Cargo locates
the development libraries through pkg-config.

## Capture and input

Run the command in the [module README](../README.md) from a desktop terminal.
Startup discovery opens GNOME's screen-sharing dialog when authorization is
needed. The temporary capture closes after discovery. Viewer sessions reuse the
saved token at `~/.local/state/kumori/streamer-agent/screencast-restore-token`,
under `XDG_STATE_HOME` when set. Delete this token to select the source again.

Desktop keyboard, pointer, and touch injection require write access to
`/dev/uinput`. Without it, video can run without input. Use the host's device
access policy; broad membership in the `input` group also grants access to
other input devices.

For gamescope, configure `[capture]` using [streamer-agent.example.toml](../streamer-agent.example.toml).
Run the agent in the compositor's PipeWire session and install `libei1` 1.4 or
later for EIS keyboard/pointer input. Set `pipewire_audio_sink` to the game's
audio sink. Native touch is unavailable in this path; the viewer uses mouse
emulation. Game images and gamescope patches remain in `containerz` until their
separate migration.

## Hardware encoders

Provide access to the GPU's DRM devices and the appropriate NVENC or VA-API
GStreamer plugin. Inspect candidates with:

```sh
gst-inspect-1.0 | rg 'va(renderD[0-9]+)?h264(lp)?enc|nvh264(device[0-9]+)?enc'
```

The agent matches hardware encoders to the capture GPU and probes startup.
Ambiguous GPU identity falls back to x264. A confirmed NVIDIA driver/library
version mismatch is fatal: the agent prints a reboot diagnosis and exits with
status 1, including when detected during later encoder checks or media failures.
Reboot the host after updating NVIDIA drivers, then restart the agent. Other
encoder failures keep their existing fallback behavior. See [encoder selection](encoders.md).

Direct viewers must reach the signaling address and WebRTC UDP ports over the
LAN or VPN. Serve the viewer over HTTP for a plain HTTP agent.
