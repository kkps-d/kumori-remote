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
these loss-correlated freezes. No old-build comparison or CPU preprocessing A/B
has established a source regression.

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
