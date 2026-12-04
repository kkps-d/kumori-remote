# Windows setup

Use Windows 10 1809 or later, Rust's MSVC toolchain, and the MSVC runtime and
development headers from GStreamer 1.28.4 or later. Audio needs Windows build
20348 or later, such as Windows 11; older supported builds stream video only.

Set the build lookup paths and runtime DLL path for your GStreamer installation.
For the per-user installer, run in PowerShell and open a new terminal afterward:

```powershell
$gst = "$env:LOCALAPPDATA\Programs\gstreamer\1.0\msvc_x86_64"
[Environment]::SetEnvironmentVariable('PKG_CONFIG', "$gst\bin\pkg-config.exe", 'User')
[Environment]::SetEnvironmentVariable('PKG_CONFIG_PATH', "$gst\lib\pkgconfig", 'User')
[Environment]::SetEnvironmentVariable('Path', [Environment]::GetEnvironmentVariable('Path', 'User') + ";$gst\bin", 'User')
```

Run the commands in the [module README](../README.md) from the logged-in desktop
session. Allow the agent through Windows Firewall on the intended private
network. The agent captures the primary display and runs as a user process.
It cannot capture the secure desktop or inject input into elevated applications
unless its own privileges allow that input.

See [encoders](encoders.md) for device selection and the diagnostic PowerShell
script, and [known issues](known-issues.md) for current driver workarounds.
