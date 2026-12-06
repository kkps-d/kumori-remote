# Run the Windows streamer agent

This archive contains the x86-64 MSVC agent. It requires Windows 10 1809 or later;
audio requires Windows build 20348 or later, such as Windows 11. Windows 11 is
the intended manual validation target. GStreamer is installed separately. Rust,
Go, and development headers are not needed to run this binary.

Install the MSVC x86-64 runtime from the official
[GStreamer download page](https://gstreamer.freedesktop.org/download/), version
1.28.4 or later and at least the build version recorded in `release.json`.
CI currently builds with 1.28.9. Use the runtime installation type. GStreamer
ships separate MinGW builds; this agent uses the MSVC build. Install the
[Microsoft Visual C++ x64 runtime](https://aka.ms/vs/17/release/vc_redist.x64.exe)
if it is not already installed.

For the default per-user GStreamer location, open PowerShell in the extracted
agent directory and run:

```powershell
$gst = "$env:LOCALAPPDATA\Programs\gstreamer\1.0\msvc_x86_64"
$env:Path = "$gst\bin;$env:Path"
.\streamer-agent.exe
```

Adjust `$gst` if installed elsewhere. The GStreamer DLL directory must be on
`PATH` before the process starts. Exit code `0xC0000135` usually means a runtime
DLL is missing.

Run in the logged-in desktop session and allow the agent through Windows
Firewall on the intended private network. It listens on port 8080 by default.
Connect from a separately hosted Kumori viewer over HTTP on a trusted LAN or
VPN. Signaling and WebRTC UDP traffic must be reachable. This direct connection
does not provide authentication or TLS. The agent cannot capture the secure
desktop, and elevated applications require matching input privileges.

For custom settings, copy `streamer-agent.example.toml` to
`streamer-agent.toml`, leave the Linux-only `[capture]` section commented, and adjust the
remaining settings. Run `./streamer-agent.exe --config ./streamer-agent.toml`.
Without a settings file, desktop capture and direct connections use defaults.
The example file is never loaded automatically.

`release.json` records the release label, source version/commit, dirty working-tree
status, and build dependencies. See `KNOWN-ISSUES.md` for platform limitations.
Before extracting, compare the archive's hash against its adjacent `.sha256` file:

```powershell
Get-FileHash .\streamer-agent-<version>-windows-x86_64.zip -Algorithm SHA256
Get-Content .\streamer-agent-<version>-windows-x86_64.zip.sha256
```
