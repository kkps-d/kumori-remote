# Gameplay hitch investigation

Diagnosis on 2026-12-19 against the source-preserving capture and media-teardown
build (`5f7cdd0`). No production behavior or Gamescope changes were made.

## Measured delivery fault

Public playback on the AMD execution host can freeze after very small RTP loss.
Two 35-second OpenArena menu samples recorded eight presentation gaps over 100 ms
each, with maxima of 850 and 867 ms. End-of-run cumulative WebRTC counters, including setup, reported 10 freezes /
6.018 seconds and eight freezes / 5.674 seconds respectively. A third interval with zero loss
had zero freezes and a maximum presentation gap of 50 ms. These are delivery
measurements; the menu samples do not establish active-match smoothness.

In the first lossy sample's aligned stats window, 14 packets were lost out of
26,651 received-or-lost packets (0.053%). During the worst seconds, about 780 RTP
packets still arrived but only 10–20 frames became decodable. Recovery coincided
with a newly decoded keyframe. Browser long-task observation recorded none;
reported jitter was around 1–2 ms. Low aggregate jitter does not exclude loss.

The actual negotiated answer contains H.264 `nack pli`, `ccm fir` and
`transport-cc`, but **no generic NACK or RTX payload**. Runtime-library
introspection shows the video transceiver's `do-nack` default is false; Kumori
does not configure it. Browser NACK counters alone therefore do not prove working
sender retransmission. The Linux encoders use a maximum keyframe interval of 60
frames. Large gaps recovering near one-second boundaries are consistent with
loss leaving an undecodable prediction chain until the next keyframe.

An isolated direct-loopback OpenArena bot match, at 1280×720/60 with GPU
preprocessing and VA encoding, had zero packet loss and zero WebRTC freezes.
Presentation gaps were p95/p99 33.3/33.4 ms, maximum 117 ms, with one gap over
100 ms. Source-to-H.264 p95/p99 was 5.92/9.92 ms. This supports a transport recovery
problem in the lossy public samples; it does not establish universally smooth
source delivery or match the public scene exactly.

## Save-loaded gameplay

Original player profiles were backed up read-only and cloned into a disposable
account; gameplay used only those copies. Public Chromium camera-motion samples
then reproduced the fault in both games at a 1280×720/60 display configuration.

| Sample | Callback gaps >100 ms | p95 / p99 / max gap | Lost / received-or-lost packets | WebRTC freeze delta |
| --- | ---: | --- | --- | --- |
| OpenArena match with bots | 9 | 33.4 / 50.1 / 966.5 ms | 17 / 27,064 (0.063%) | 8 / 4.289 s |
| Witcher existing outdoor save | 6 | 16.8 / 33.4 / 1999.9 ms | 12 / 27,465 (0.044%) | 6 / 5.418 s |

Frame callbacks cover approximately 35 seconds; cumulative WebRTC counter deltas
use the aligned first-to-last stats window (34.314/34.119 seconds). Callback gaps
and WebRTC freeze counts use different definitions and boundaries. Earlier
cumulative startup/preparation freezes are excluded from these deltas. Neither
gameplay sample recorded a browser long task. The public answer again omitted
generic NACK/RTX. The direct control used a separate bot match and higher bitrate,
so it is a route-isolation control, not a perfectly matched scene A/B.

## Attribution and next change

Confidence is high that unrecovered RTP loss causes the measured public freezes;
both measured gameplay scenes reproduce the same delivery fault. Applicability
to every reported hitch remains open. The sampled relay host had no UDP receive/send-buffer errors, interface drops or qdisc drops.
This does not locate the loss on the route, exclude bursts, or establish adequate
TURN pacing. Public service memory was stable in the bounded observations, with
no restart. Host counters do not exclude drops inside the relay container.
Periodic tasks also continued during loss-free playback, so timer coincidence is insufficient evidence of a cause.

The next smallest justified implementation candidate is to enable video
transceiver NACK/retransmission before answer negotiation and verify generic NACK,
RTX association and actual repair counters. Validate it in an isolated runtime
with repeatable sparse RTP loss, using the same moving scene and stream settings;
compare damaged-frame recovery time, freezes, latency and bandwidth against the
current build. Confirm PLI/FIR reaches the encoder and requests an immediate IDR.
Do not shorten GOP or change bitrate, GPU path or Gamescope defaults as a substitute
for proving recovery. This candidate has not been implemented or deployed.

To locate loss next, correlate RTP sequence numbers and monotonic send/arrival
times at the sender and relay ingress/egress with browser loss deltas. Retain
header-only summaries, not media payloads or credentials. Sample socket/softnet
drops inside the relay network namespace as well as host qdiscs. Repeat with
one path or pacing factor changed at a time.

## Limits and evidence

Measurements use headless Chromium on the execution host; the user's exact
browser and hardware decoder path are unverified. Chromium withheld the decoder
implementation in these stats. The 200 ms bus read holds a shared media lease,
but ordinary frame processing does not take that lease; no evidence ties it to
these loss-correlated freezes. At that stage, no old-build comparison or CPU preprocessing A/B
had established a source regression.

Private profiles, screenshots, frame callbacks, stats, timing CSVs, relay counters,
negotiation summaries and diagnostic scripts remain in ignored
`.local/hitch-investigation/`. No raw SDP or tokens were retained in those
measurement outputs. Early failed harness attempts are retained separately and
excluded from the successful comparisons.

Cleanup restored the disposable profiles from their pre-test backups and verified
the original profiles against read-only backup archives. Test accounts are disabled,
all created game workloads stopped, and the authoritative node/public services
remain available. Diagnostic helpers are ignored local artifacts; no production
code hook was retained. The unrelated credential-restoration documentation diff
was preserved.

## Reconstructed predecessor agent comparison

On 2026-12-19 the unmodified predecessor agent at web-remote-desktop
`321a244f2a9bb6e62a6db986259698a426cd3ca1` was rebuilt offline and installed
in a disposable OpenArena image. Its binary SHA-256 is
`68267cf468cb9c435a5b8fd658169075e3fe7bac30798a967f2d8dbab8c4db63`.
The new control used the deployed teardown-fix binary identified above.

This is an **agent comparison on a shared reconstructed runtime**, not acceptance
of the complete historical stack. Historical container images were unavailable.
Both used current runtime dependencies (GStreamer 1.28.2, Gamescope
3.16.20+ds-1+containerz6), existing read-only OpenArena 0.8.8 assets, AMD VA-API,
1280×720 display/encode at 60 fps, 8 Mbps and local Playwright Chromium. Private
diagnostic signaling ran on the same public relay host through SSH forwarding;
the original session service, runner and viewer were bypassed for both agents.
Selected candidates were relay/relay on every completed sample. Production
routing and services stayed available.

Each fresh profile ran aggressor with four minimum players and followed a live
bot through actual input commands. Screenshots verify following mode. Matches
and bot selections were independently generated, not identical demos. Samples
were sequential with no competing game containers, 40 seconds each; table
counter deltas span the first-to-last one-second observations. Presentation gaps
use callbacks after the first observation. Startup and invalid/overlapping early
harness attempts are excluded and retained privately. No synthetic loss was used.

| Agent / trial | Aligned seconds | Gap p95 / p99 / max (ms) | Gaps >100 ms | Lost / received-or-lost | Freeze count / seconds |
| --- | ---: | --- | ---: | --- | --- |
| legacy 1 | 38.96 | 16.8 / 50.0 / 1666.6 | 8 | 427 / 30119 (1.418%) | 7 / 4.768 |
| legacy 2 | 38.97 | 33.3 / 33.4 / 1000.1 | 2 | 29 / 29794 (0.097%) | 2 / 1.917 |
| legacy 3 | 38.88 | 16.8 / 33.4 / 600.0 | 8 | 69 / 29859 (0.231%) | 4 / 1.606 |
| new 2 | 38.96 | 50.0 / 749.9 / 1383.3 | 27 | 215 / 29003 (0.741%) | 22 / 16.669 |

Every completed trial omitted generic NACK and RTX in the answer, reported zero
received retransmissions, zero PLI/FIR deltas and zero browser long tasks. Browser
NACK counters increased despite the missing negotiated recovery; they are not
proof of sender repair. Sender encoded approximately 59 fps with mean encoding
around 4.8–4.9 ms while receiver decoding stalled. Timing averages do not exclude
capture tails. Loss and scenes differ, so freeze totals cannot rank the agents.

The old agent reproduces long loss-associated freezes in moving gameplay. The
missing retransmission configuration therefore predates the migration at least
in the preserved predecessor source. Confidence is high in that scoped result;
it does not prove that the exact historical deployment had the same loss rate,
or exclude additional new implementation defects. New-agent setup failures are
recorded separately in private evidence and are not counted as gameplay freezes.
Their cause is unresolved. No production recovery or cadence changes were made.

Evidence and reconstruction/start-stop helpers are in ignored
`.local/legacy-comparison/`. Repeated packet loss already occurred naturally;
controlled loss was unnecessary for reproduction, but remains appropriate for
comparing a future retransmission fix fairly. Original profiles and accounts were
never opened by this comparison; disposable profiles lived only in test
containers. The original credential-restoration documentation diff is preserved.

Completed comparison setup attempts: legacy 3/3 valid moving-scene windows; new
1/5 valid, two signaling timeouts, one first-video timeout and one diagnostic
connection failure. Setup failures do not establish a production regression in
this custom harness. The diagnostic service had zero restarts; sampled host and
relay-namespace UDP buffer/error counters stayed zero. This does not locate the
loss. Final cleanup stopped diagnostic signaling and removed test containers;
public HTTP returned 200 and the front desk remained active with zero restarts.
The comparison image and ignored restart helpers remain available.
