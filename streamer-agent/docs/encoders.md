# Encoders

The agent uses H.264 so viewers, including smart TVs and low-power devices, can decode it in hardware. Encoder startup probes and the live pipeline require constrained-baseline to match the browser's selected profile. Encoders that only produce ordinary baseline are unavailable.

## Linux

The agent prefers NVENC, then VA-API, then x264. A hardware encoder must match the capture GPU and pass a short startup check with the session's starting size, frame rate and bitrate. The picker shows why a candidate is unavailable.

The agent discovers DRM devices under `/dev/dri` and resolves their physical GPU identities through sysfs. A card and render node on the same GPU count as one. GNOME portal capture requires an exact match between the compositor's Wayland DMA-BUF feedback and a visible DRM device. Named PipeWire capture uses hardware when exactly one GPU is visible. If capture GPU identity is missing or ambiguous, the agent uses x264.

GPU preprocessing and its CPU fallback are described in [Linux GPU video](gpu-video.md).

NVENC uses the NVIDIA driver and GStreamer's nvcodec plugin. VA-API uses the installed VA driver and GStreamer's va plugin. See [Linux development](linux-setup.md#hardware-encoders).

The VA-API H.264 encoder uses one reference frame by default. On AMD DRM devices using the standard RadeonSI driver, it also selects `target-usage=1`. See the [RX 6650 XT benchmark results](amd-vaapi-benchmark.md).

## Windows

The agent disables both hardware and software Media Foundation encoders when NVENC is available. Mixing the two can break subsequent NVENC sessions until the agent restarts. See [known encoder issues](known-issues.md#encoders) for affected versions and measured AMF performance.

D3D12 encoding requires a GPU and driver with D3D12 Video Encode support.

### Element names

Names vary per machine. GStreamer registers one element per GPU, and extra adapters get a `deviceN` suffix (`mfh264device1enc`, `d3d12h264device2enc`). The unsuffixed name is the first adapter. List them with their vendor or GPU name:

```powershell
& "$env:LOCALAPPDATA\Programs\gstreamer\1.0\msvc_x86_64\bin\gst-inspect-1.0.exe" | Select-String "h264.*enc"
```

The Microsoft software encoder is the `mfh264*enc` whose description says "H264 Encoder MFT" without a vendor name.

To check viewer-side decoding (smart TVs), pick the encoder in the client's stream settings popover; it switches live.
