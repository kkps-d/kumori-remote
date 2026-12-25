# RX 6650 XT VA-API benchmark results

Tests used Mesa 26.2.4, GStreamer 1.28.2, Gamescope DMA-BUF capture, VA GPU preprocessing, and constrained-baseline H.264. Bitrates are received video RTP payload. Percentiles are based on one-second samples.

## Synthetic 1080p120

Gamescope and VA preprocessing sustained 120 fps with the moving `vkcube` scene. Over loopback WebRTC at an 8 Mbps target, the two-reference build averaged 95.74 decoded fps and 9.72 ms median encode time. With one reference frame, it averaged 119.87 decoded fps and 6.23 ms median encode time. The one-reference run averaged 9.28 Mbps. Both runs recorded zero packet loss and dropped frames.

## OpenArena 1080p120 over LAN

Each run sampled 30 seconds of the same OpenArena 0.8.8 replay after five seconds of warmup. All four runs recorded zero packet loss, receiver frame drops, and freezes.

| Target (Mbps) | Reference frames | Average decoded fps | Average Mbps | p95 Mbps | Peak Mbps |
| ---: | ---: | ---: | ---: | ---: | ---: |
| 8 | 2 | 93.24 | 5.91 | 6.68 | 6.98 |
| 8 | 1 | 119.35 | 8.26 | 10.32 | 10.88 |
| 25 | 2 | 84.50 | 18.30 | 19.57 | 20.28 |
| 25 | 1 | 118.22 | 25.64 | 27.02 | 27.56 |

HUD text and wall textures remained visible in sampled stills for both reference counts. At 8 Mbps, both showed more softness and blockiness than at 25 Mbps. Corresponding stills captured slightly different moments, so the comparison was qualitative.

## Minecraft with one reference frame

Each stream targeted 8 Mbps and the frame rate shown in the table. The loopback receiver sampled 100 one-second windows after five seconds of warmup. The workload used a rotating spectator camera in the same vanilla Minecraft Java 1.21.11 world. Concurrent cases ran separate game instances and streams simultaneously. p99 uses nearest rank. Sender metadata confirmed DMA-BUF capture and VA GPU memory at the encoder input for every stream.

| Case | Stream | Decoded fps avg | Decoded fps p99 | Mbps avg | Mbps p99 | Receiver frame drops |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| 1 × 720p120 | 1 | 116.78 | 119.95 | 9.96 | 10.56 | 3 |
| 1 × 1080p120 | 1 | 117.62 | 119.91 | 10.27 | 11.19 | 9 |
| 2 × 720p120 | 1 | 114.68 | 119.03 | 9.71 | 10.52 | 6 |
| 2 × 720p120 | 2 | 114.74 | 118.94 | 9.72 | 10.36 | 9 |
| 2 × 1080p120 | 1 | 87.25 | 89.96 | 7.51 | 8.33 | 6 |
| 2 × 1080p120 | 2 | 87.06 | 89.01 | 7.53 | 8.32 | 14 |
| 4 × 720p60 | 1 | 58.38 | 60.06 | 8.73 | 9.49 | 0 |
| 4 × 720p60 | 2 | 58.26 | 61.02 | 8.68 | 9.58 | 0 |
| 4 × 720p60 | 3 | 58.03 | 60.04 | 8.66 | 9.62 | 0 |
| 4 × 720p60 | 4 | 58.40 | 60.06 | 8.72 | 9.62 | 0 |

All streams recorded zero packet loss and freezes. At 1080p, median encode time was 6.21 ms for the single stream and 10.65 and 10.63 ms for the two concurrent streams. The frame interval for 120 fps is 8.33 ms.

The four 720p60 streams averaged 34.80 Mbps of received video payload in total. Sender throughput matched decoded fps on all four streams, and median encode time ranged from 3.10 to 5.40 ms.

### Three and four concurrent 720p60 streams

The streamer-agent release build from `b48be1c` produced the following results with the same workload and 8 Mbps target per stream. Both cases recorded zero packet loss, receiver frame drops, and freezes.

| Concurrent streams | Stream | Decoded fps avg | Decoded fps p99 | Mbps avg | Mbps p99 |
| ---: | ---: | ---: | ---: | ---: | ---: |
| 3 | 1 | 59.20 | 60.96 | 8.83 | 9.49 |
| 3 | 2 | 59.29 | 60.03 | 8.87 | 9.73 |
| 3 | 3 | 59.19 | 60.03 | 8.80 | 9.39 |
| 4 | 1 | 58.83 | 61.01 | 8.79 | 9.52 |
| 4 | 2 | 58.00 | 60.12 | 8.66 | 9.58 |
| 4 | 3 | 58.10 | 61.04 | 8.65 | 9.35 |
| 4 | 4 | 58.00 | 61.04 | 8.67 | 9.72 |

Total received video payload averaged 26.50 Mbps with three streams and 34.77 Mbps with four.

### VA-API quality-level throughput

Two simultaneous 1080p120 synthetic pipelines sustained about 86 fps each with `target-usage=4`, the installed GStreamer default. Values 1, 2, and 3 reached 120 fps each. Values 5–7 stayed around 85–87 fps each. A VA trace confirmed the values reached Mesa as `quality_level`. Mesa interprets these as preset and feature settings on RadeonSI. [Mesa VA source](https://fossies.org/dox/mesa-26.2.3/gallium_2frontends_2va_2encode_8c_source.html)

The dual Minecraft workload at an 8 Mbps target per stream reproduced the throughput improvement with the following temporary builds. Both kept one H.264 reference frame. Each candidate had one 100-second loopback run, zero packet loss, and zero freezes. The runs used corresponding views of the same rotating scene without a matched-frame quality comparison.

| Target usage | Stream | Decoded fps avg | Decoded fps p99 | Mbps avg | Mbps p99 | Receiver frame drops |
| ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| 1 | 1 | 114.61 | 118.06 | 9.27 | 9.89 | 26 |
| 1 | 2 | 115.82 | 119.05 | 9.38 | 10.11 | 21 |
| 3 | 1 | 116.65 | 118.99 | 10.28 | 10.94 | 21 |
| 3 | 2 | 115.28 | 118.03 | 10.18 | 10.90 | 23 |

Over a ten-second sample, the summed encode-engine busy time across both sender DRM clients averaged 71% of wall time at value 1 and 55% at value 3. Average video payload across both streams was 18.65 and 20.45 Mbps, respectively.

### 1080p60 visual comparison at a 15 Mbps target

Both presets encoded the same 249 captured Minecraft frames with one reference frame. Luma PSNR compares the brightness channel to the captured NV12 input. Both showed some compression in fine foliage, and the matched stills looked similar at normal viewing size. The short offline sample used different emitted bitrates, and the intended spectator position was unverified.

| Target usage | Offline emitted Mbps | Luma PSNR (dB) | Live received Mbps | Live decoded fps |
| ---: | ---: | ---: | ---: | ---: |
| 1 | 16.55 | 33.11 | 15.65 | 59.20 |
| 3 | 18.15 | 34.53 | 15.60 | 59.33 |

The live figures come from separate 30-second loopback runs with verified VA GPU input. Both recorded zero packet loss, receiver frame drops, and freezes. The live bitrate measurements and offline luma scores come from different captures.
