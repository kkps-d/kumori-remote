# Set up a Linux host

Use this guide on the computer whose desktop you want to stream. The packaged
agent targets **Ubuntu 26.04 LTS x86-64 with GNOME Wayland**. Older Ubuntu releases
and other distributions are unverified. You need a logged-in desktop session;
an SSH shell alone cannot grant screen-sharing access.

If you have not chosen your deployment yet, start with the
[configuration A guide](README.md).

## 1. Install the runtime

Open a terminal in the GNOME desktop and install GStreamer:

```sh
sudo apt update
sudo apt install gstreamer1.0-tools gstreamer1.0-plugins-base \
  gstreamer1.0-plugins-good gstreamer1.0-plugins-bad \
  gstreamer1.0-plugins-ugly gstreamer1.0-nice gstreamer1.0-pipewire gstreamer1.0-gl
```

Keep the host's GPU driver installed and working. Hardware encoding also needs
the corresponding GStreamer plugin and access to the GPU devices. The agent
can fall back to software x264 encoding, which uses more CPU. See
[encoder diagnostics](../../../streamer-agent/docs/encoders.md) if hardware
encoding is unavailable.

## 2. Extract the agent

Download the Ubuntu agent archive and its adjacent `.sha256` file from the
artifact run you selected. In the download directory, verify it before
extracting. Replace `<version>` with the label in your filename:

```sh
sha256sum -c streamer-agent-<version>-ubuntu-26.04-x86_64.tar.gz.sha256
tar -xzf streamer-agent-<version>-ubuntu-26.04-x86_64.tar.gz
```

The checksum check should report `OK`. Open a terminal in the extracted directory
containing `streamer-agent`. Rust and development headers are not needed to run
this archive.

If you prefer to build the agent, follow
[Linux source setup](../../../streamer-agent/docs/linux-setup.md) and the
[build command](../../../streamer-agent/README.md#setup) instead of this step.

## 3. Enable desktop input

The agent needs permission to write to `/dev/uinput` to create virtual keyboard,
mouse and touch devices. Video can work without this permission.

Check access as the desktop user who will run the agent:

```sh
test -w /dev/uinput && echo "Input access is ready"
```

If it prints nothing, use your host's device-access policy to grant this user
access. For a temporary setup on a host you administer, you can grant access to
just the current user:

```sh
sudo apt install acl
sudo modprobe uinput
sudo setfacl -m "u:$(id -un):rw" /dev/uinput
test -w /dev/uinput && echo "Input access is ready"
```

This permission must be reapplied after reboot or device recreation. For a
persistent deployment, arrange a device rule through your host's access policy.
Adding the user to the broad `input` group also grants access to other input
devices. Run the agent as your desktop user, without `sudo`.

## 4. Start the agent and approve capture

From the extracted agent directory:

```sh
./streamer-agent
```

Approve GNOME's screen-sharing dialog and select the screen to share. The agent
checks capture during startup, then listens on port `8080`. Keep the terminal
open. If approval takes longer than 60 seconds, dependent capabilities can stay
unknown; the agent retries unresolved checks when a viewer connects.

For the first connection, use a single monitor. The current desktop input mapping
covers the whole desktop and may not match the captured picture with multiple
monitors.

Return to [Make the host reachable](README.md#2-make-the-host-reachable), then
serve the viewer and connect.

## Optional: save your settings

The first run needs no configuration file. To customize it, copy the supplied
example in the extracted agent directory:

```sh
cp streamer-agent.example.toml streamer-agent.toml
```

Edit `streamer-agent.toml`. Keep `[direct]` enabled and leave `[capture]` commented
for GNOME desktop capture. The example includes stream overrides; review them
before using it. Defaults must fit within their corresponding frame-rate and
bitrate limits.

Stop the agent with `Ctrl+C`, then restart it with the file explicitly selected:

```sh
./streamer-agent --config ./streamer-agent.toml
```

Without `--config`, the agent looks beside its executable for
`streamer-agent.toml`. An absent file enables direct connections by default;
an existing file without `[direct]` disables them. Setting
`loopback_only = true` under `[direct]` restricts HTTP access to this computer.
`bind_address` can select a particular LAN or VPN IPv4 address, but only controls
the HTTP listener, not WebRTC routing.

For gamescope or another named PipeWire source, follow the
[capture setup](../../../streamer-agent/docs/linux-setup.md#capture-and-input)
instead of the GNOME approval step. It needs the source's native dimensions,
the same PipeWire session, an EIS socket for keyboard/mouse input, and a named
audio sink. Container runtime setup is documented
[with the streaming image](../../../container-repository/images/streamer/README.md).

## Troubleshooting

- **No sharing dialog or capture fails:** launch from the logged-in GNOME Wayland
  desktop. Confirm PipeWire and the desktop portal are available in that session.
- **Wrong screen is remembered:** stop the agent, delete
  `~/.local/state/kumori/streamer-agent/screencast-restore-token`, and start again.
  If `XDG_STATE_HOME` is set, the path starts there instead of `~/.local/state`.
- **Video works but controls do not:** repeat the `/dev/uinput` access check as
  the agent's user, then restart the agent after granting permission.
- **NVIDIA driver/library mismatch:** reboot the host after the driver update,
  then restart the agent. Restarting only the agent or container is insufficient.
- **More detail is needed:** stop the agent and run
  `RUST_LOG=debug ./streamer-agent` with your usual `--config` argument, if any.
  See the [known issues](../../../streamer-agent/docs/known-issues.md) for further
  platform limits.
