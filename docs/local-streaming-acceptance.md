# Local streaming acceptance — 2026-12-20

This report covers the twelve local remediation groups based on `26cdada`.
It does not replace the completed [AMD game acceptance](amd-five-validation.md),
its approved HoloCure exception, or the separate NVIDIA/public acceptance gates.
Production services, deployment configuration, game assets and player volumes
were not changed.

## Measurement scope

The [harness](../streamer-agent/scripts/latency-acceptance.py) compares matched
`cargo build --release --offline --locked` builds: unchanged `26cdada` and the
candidate working tree. Both use the same cached runtime image, synthetic moving
X11 scene, VA-API encoder and 1280×720 at 60fps / 8000kbps. Each build runs three
30-second samples without induced loss and three at 0.05% seeded packet loss;
paired order alternates. There are four seconds of warm-up before each sample.
The harness snapshots its viewer/scene sources and records binary/image identities.

Chromium sends a Space input over the real WebRTC data channel. The scene flips
a corner square, and the viewer measures from input send to the corresponding
video-frame callback timestamp. Canvas readback identifies the flip but is not
included after that timestamp. This is an input-to-decoded-browser-frame proxy,
not input hardware to display photons. Browser scheduling, GPU load and frame
phase introduce variation. It is neither a public TURN nor a physical-display test.

The baseline and candidate share encoder, bitrate, GOP, frame queues and existing
jitter-buffer settings. The candidate explicitly enables NACK on the video
transceiver; negotiated RTX repairs lost packets. No buffering increase was made.
A small measured difference cannot establish mathematically identical latency
across every device/network; report the distribution rather than promise that.

Each run uses its own labeled container and bridge network, no player volume,
and only explicitly supplied DRM devices. Netem operates solely on the temporary
container’s eth0. Containers/network are removed and absence is checked in a
finally block. No host traffic shaping or production restart is performed.

## Results

Final release measurements and cleanup evidence are in
[the machine-readable report](local-streaming-acceptance.json). Raw per-run
samples, source snapshots and container logs remain in the ignored
`.local/latency-acceptance/release-acceptance/` directory. Earlier debug smoke and
diagnostic runs are excluded from acceptance: the longer diagnostic changed
measurement code mid-run and is retained only for diagnosis.

| Loss | Build | Samples | Input p50 / p95 / p99 (ms) | Freezes | RTX received | Max frame gap (ms) |
| --- | --- | ---: | --- | ---: | ---: | ---: |
| 0% | baseline | 421 | 58.3 / 74.4 / 86.1 | 0 | 0 | 50.0 |
| 0% | candidate | 418 | 57.4 / 74.5 / 83.3 | 0 | 0 | 50.1 |
| 0.05% | baseline | 349 | 57.9 / 511.5 / 891.3 | 33 | 0 | 983.3 |
| 0.05% | candidate | 416 | 57.6 / 74.8 / 84.0 | 0 | 47 | 50.1 |

Loss-free p95 differs by only +0.1ms, within the observed trial ranges
(baseline 72.1–75.4ms, candidate 74.1–75.0ms); median and p99 are lower.
Neither build lost packets or froze in the loss-free samples. This provides no
measurable evidence of a loss-free regression in this local configuration;
it does not prove exact equality or establish a public/physical latency gate.

At 0.05% induced loss, all three candidate answers negotiated generic NACK/RTX.
The candidate recovered 47 lost packets via 47 retransmissions, with zero freezes
and no frame gaps over 100ms. The baseline lost 48 packets, received no RTX,
and reported 33 freezes totaling 19.542 seconds. Public-route/gameplay acceptance
must still establish behavior under its actual RTT, loss and load.

## Functional acceptance and limits

- Front-desk and node-agent Go race suites and vet pass, including enrollment
  post-commit read failure, isolated authority reconnect, forced-stop persistence,
  terminal-secret cleanup, private file bounds, strict Bearer/headers and fresh
  inventory during a blocked per-player Stop.
- Client builds/unit tests and both browser suites pass. Front-desk acceptance
  uses disposable real HTTP/WSS/SSE fixtures with simulated media; actual VA-API
  video and input are exercised by the isolated latency harness. Browser checks
  retain terminal reasons across failed workload polls and preserve uncertain
  keys across expiry, account changes and late replies.
- Rust unit/integration tests and clippy pass. Six default-suite tests require
  additional plugins/devices or an isolated plugin environment and remain ignored.
  Consent cancellation on a real GNOME portal, hung native-driver calls and
  Windows live behavior remain unaccepted. The MinGW cross compiler is absent.
- Controlled sparse loss validates retransmission locally. Actual public-route
  loss, public TURN streaming, NVIDIA streaming, physical audio/display latency,
  endurance and two-node storage acceptance remain separate.

To reproduce, build immutable baseline/candidate release binaries and run from
`streamer-agent` with disposable local Docker access:

```sh
python3 scripts/latency-acceptance.py \
  --baseline <baseline-binary> --candidate <candidate-binary> \
  --device <DRM-card> --device <render-node> \
  --output ../.local/latency-acceptance/<fresh-directory> \
  --trials 3 --seconds 30
```

The cached `kumori/streamer:dev` image must already exist; the harness never pulls
it. Require identical media settings and a quiet host for comparisons. A failed
run or incomplete set of samples is not acceptance, even if cleanup succeeds.
