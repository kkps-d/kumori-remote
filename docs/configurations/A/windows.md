# Set up a Windows host

Use this guide on the computer whose desktop you want to stream. **Windows 11
x86-64** is the intended validation target. Windows 10 version 1809 or later can
run the agent, but audio needs Windows build 20348 or later.

Run in a logged-in desktop session. The agent captures the primary display;
it cannot show or control the lock screen or UAC secure desktop.

If you have not chosen your deployment yet, start with the
[configuration A guide](README.md).

## 1. Install the runtime

Install the **MSVC x86-64** runtime from the official
[GStreamer download page](https://gstreamer.freedesktop.org/download/). Choose
the runtime installation type. The agent does not use the separate MinGW build.

Use GStreamer 1.28.4 or newer, and at least the build version recorded in the
agent archive's `release.json`. Install the
[Microsoft Visual C++ x64 runtime](https://aka.ms/vs/17/release/vc_redist.x64.exe)
if it is not already installed. Keep the host's GPU driver installed and working.
Rust, Go and development headers are not needed to run the agent archive.

## 2. Extract the agent

Download the Windows agent archive and its adjacent `.sha256` file from the
artifact run you selected. Open PowerShell in the download directory and compare
the archive's SHA-256 hash with the text file. Replace `<version>` with the label
in your filename:

```powershell
Get-FileHash .\streamer-agent-<version>-windows-x86_64.zip -Algorithm SHA256
Get-Content .\streamer-agent-<version>-windows-x86_64.zip.sha256
```

The hash values should match, ignoring letter case. Extract the ZIP into a
directory you can keep, then open PowerShell in the extracted directory
containing `streamer-agent.exe`.

If you prefer to build the agent, follow
[Windows source setup](../../../streamer-agent/docs/windows-setup.md) and the
[build command](../../../streamer-agent/README.md#setup) instead of this step.

## 3. Start the agent

Make GStreamer's DLLs available in this PowerShell session, then start the agent:

```powershell
$gst = "$env:LOCALAPPDATA\Programs\gstreamer\1.0\msvc_x86_64"
$env:Path = "$gst\bin;$env:Path"
.\streamer-agent.exe
```

The path above is the default per-user installation. Change `$gst` if you
installed GStreamer elsewhere. Run these commands again when using a new
PowerShell session.

Keep the terminal open. The agent should listen on port `8080`. If Windows
Firewall asks, allow the executable on the intended private network. Its rules
must permit both HTTP session control and WebRTC UDP traffic from your trusted
devices. Keep access scoped to your LAN or VPN.

Return to [Make the host reachable](README.md#2-make-the-host-reachable), then
serve the viewer and connect. For the input check, use a normal text editor;
elevated applications can reject input from an unelevated agent.

## Optional: save your settings

The first run needs no configuration file. To customize it, copy the supplied
example in the extracted agent directory:

```powershell
Copy-Item .\streamer-agent.example.toml .\streamer-agent.toml
```

Edit `streamer-agent.toml`. Keep `[direct]` enabled and leave the Linux-only
`[capture]` section commented. The example includes stream overrides; review
them before using it. Defaults must fit within their corresponding frame-rate
and bitrate limits.

Stop the agent with `Ctrl+C`, then restart it in the same PowerShell session:

```powershell
.\streamer-agent.exe --config .\streamer-agent.toml
```

Without `--config`, the agent looks beside its executable for
`streamer-agent.toml`. An absent file enables direct connections by default;
an existing file without `[direct]` disables them. Setting
`loopback_only = true` under `[direct]` restricts HTTP access to this computer.
`bind_address` can select a particular LAN or VPN IPv4 address, but only controls
the HTTP listener, not WebRTC routing.

## Troubleshooting

- **The program closes immediately or reports `0xC0000135`:** confirm the MSVC
  x86-64 GStreamer runtime is installed and its `bin` directory is on `PATH`
  before starting the agent. Check the Visual C++ runtime too.
- **The local capability URL works but remote access fails:** check the host
  address and Windows Firewall profile/rule scope. A rule for TCP alone does
  not permit the WebRTC UDP stream.
- **Some windows ignore input:** Windows requires matching privileges to inject
  input into elevated applications. UAC secure-desktop prompts remain out of
  reach. Complete those prompts locally.
- **Playback breaks after changing encoders:** select a previously working
  encoder or restart the agent. The tested Microsoft CPU encoder has a
  [live-switch playback issue](../../../streamer-agent/docs/known-issues.md#encoders).
- **More detail is needed:** stop the agent, run `$env:RUST_LOG = "debug"`, then
  start it again with your usual arguments in the same terminal. See the
  [known issues](../../../streamer-agent/docs/known-issues.md) for driver and
  encoder limitations.
