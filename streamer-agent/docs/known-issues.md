# Known issues

## Streaming

- **NVIDIA driver/library mismatch** (Linux). After a driver update, NVML can detect that the loaded kernel module and user-space libraries differ. The agent exits with status 1. Reboot the host, including for container deployments, then restart the agent.
- **Frame rate can exceed the target** (Windows). At a 120 fps target, the agent averaged 132 fps over 12 seconds and the Android overlay reached 144 fps. A fresh session held near 120 fps. The trigger is unknown.
- **NVENC bitrate can peak above target** (Windows). An 8 Mbps average target reached 14.9 Mbps in the viewer’s one-second receive-rate window during fullscreen motion.
- **Named PipeWire capture needs a configured audio sink** (Linux). Set `pipewire_audio_sink` to stream its monitor. Gamescope keyboard and mouse input requires the EIS socket. The viewer can use touch to emulate a mouse.
- **The portal stream cursor can't be hidden** (Linux). The ScreenCast portal fixes the cursor mode per session, so the cursor is always embedded.
- **One monitor only** (Linux). Absolute and touch coordinates cover the whole desktop, which matches the stream only with one monitor.
- **Named PipeWire capture uses x264 on multi-GPU Linux systems.** Gamescope does not report its render GPU through PipeWire. Portal capture uses the GNOME compositor's render GPU when it is available.

## Audio

- **Viewing on the agent's own computer echoes when unmuted** (all). The agent captures everything the computer plays, including the client's playback. Sessions with an agent on `localhost` start muted; a LAN address of the same computer doesn't. Linux has no equivalent of Windows' process-loopback exclusion, so the agent's own output is captured too.
- **No audio on Windows builds before 20348** (Windows). Process loopback needs Windows 10 build 20348 or later (e.g. Windows 11); older builds stream video only.
- **The host's volume and mute don't apply** (all). Capture happens before them, so the viewer hears full volume while the host is muted, and the host's speakers keep playing.

## Encoders

- **Ordinary baseline output is unavailable** (all). The browser-selected H.264 profile requires constrained-baseline. Encoders that cannot produce it, including the tested AMF and AMD Media Foundation paths, fail the startup probe.
- **Microsoft CPU live switching degrades playback** (Windows). With GStreamer 1.28.9, `mfh264device1enc` produced washed-out/ghosted video and about 26–29 decoded fps at a native 60 fps target in Chrome 158 and the in-app browser, while agent statistics counted about 60 encoded fps. Drops and freezes accumulated; switching back to D3D12 restored clean 59–60 fps.
- **Media Foundation can break NVENC until the agent restarts** (Windows). After NVENC has run, using a Media Foundation encoder in the same process makes later NVENC sessions fail with `NV_ENC_ERR_INVALID_VERSION`. Reproduced with GStreamer 1.28.8 and NVIDIA driver 610.88. The agent disables the Media Foundation encoders when NVENC is available.
- **AMF was slow on the tested Radeon iGPU** (Windows). About 17 ms per frame at 1080p60, close to the full frame budget. A discrete Radeon card is unverified.

## Input

- **Elevated windows ignore input** (Windows). Windows blocks injected input to elevated windows unless the agent also runs elevated (UIPI).
- **The secure desktop is out of reach** (Windows). UAC prompts and the lock screen run on the secure desktop, which the agent can neither capture nor control.
- **Canceled touches end like lifts** (all). Windows ignores the cancel flag on synthetic touch, and Linux has no touch cancel, so a touch the agent cancels (on `releaseAll` or a disconnect) can still tap or click.
- **The agent needs Windows 10 1809 or later** (Windows). Older versions lack the synthetic pointer devices it uses for touch, so it doesn't start there.
- **Ctrl+Alt+Del can't be injected** (Windows). `SendInput` can't produce it. `SendSAS` can, but only from a service or with the "software SAS" policy enabled.
- **Desktop input needs write access to `/dev/uinput`** (Linux). Grant access through host device policy. Membership in the `input` group also grants access to other input devices. Without write access, video can still stream.
- **Relative moves are accelerated** (Linux). The desktop applies its pointer acceleration to the relative mouse device, so relative mode isn't 1:1 as on Windows.
- **Esc exits Pointer Lock** (all). The game viewer and Gaming mouse mode forward an Escape press when the browser releases capture. Gaming can use a menu click to regain capture when play resumes. Click the stream again if the browser declines and the capture prompt stays visible. In the standalone viewer's Relative mode, Escape reaches the remote computer while Keyboard Lock is active (`localhost` in fullscreen).

## Plain HTTP

- **HTTP limits signaling and browser APIs** (all). Network peers can tamper with unencrypted signaling. Browsers block requests from an HTTPS client page to a remote HTTP agent. Secure-context APIs such as clipboard and Keyboard Lock require a trustworthy origin, such as `localhost` during HTTP development.

## GStreamer workarounds

- **Missing GStreamer DLLs** (Windows). If startup fails with `0xC0000135`, check that the GStreamer runtime’s `bin` directory is on `PATH` before launching the agent. For build-time lookup paths, see [Windows setup](windows-setup.md).
