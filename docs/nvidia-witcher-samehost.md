# Witcher same-host NVIDIA validation

2026-12-21, base `b761a40`, after the operator freed disk space. The published
runtime passed same-host Front Desk launch, authenticated embedded relay video/
audio/input, cached recreation, saved-game reload and player isolation. This
closes the installation-capacity blocker from the [earlier follow-up](nvidia-registry-followup.md),
but does not accept every runtime/deployment gate: the failures below remain open.

## Accepted evidence

The unchanged published installation was copied into an ordinary local disk
directory: 63,791,981,304 bytes, 1,808 source files matching the retained source
manifest, and the expected publication record. All 1,808 checksums also passed
through the local NFSv4.2 export as UID 1000, and an actual software write was
rejected. A public test CA file was added only to the disposable copy for private
TLS signaling; no game file or production installation changed.

Service and client engines used separate native Docker/containerd stores, sockets
and named bridges. Firewall and forwarding mutation were disabled. The client
started with zero images and containers; no runtime image was imported. The local
registry was seeded from the exact published index `91465c5f…`, config `f270ec4e…`;
its equivalent platform manifest was `1c147237…`. Hardware remained RTX 5080,
driver 595.112.07, Toolkit 1.20.3.

An actual synthetic player's Front Desk Quick launch produced observed
Preparing → Starting → Running states. The same-host HTTPS/WSS Front Desk,
registry, NFS and TURN services were private test instances. The embedded viewer
connected with relay candidates on both ends, decoded video at 60 fps and received
nonzero audio. In-game menus, movement and camera input passed through its
authenticated input channel. Physical speaker audibility remains unaccepted.

A known earlier synthetic save was restored only after confirming that this test
profile had no save files. Continue loaded Kaer Morhen. The player moved, turned
the camera, created a **new** quicksave in this run and changed Master Volume from
86 to 83 in the actual Sound menu. Normal Stop removed the container. On
recreation, the new save and settings hashes matched exactly; Continue loaded the
new save, and the Sound menu displayed 83. This is actual new-save persistence,
not merely the presence of the imported fixture.

The new quicksave SHA-256 is
`41cc1c7ff7d29cc2465ed62b666c707f56d2007d46cb1afdfe621abc4c1c7a94`;
settings SHA-256 is
`3d0503cffec5e00687ac20996f7079db8942efb9ce4fce63f7b48337369a7286`.
An actual cached-launch registry interval contained manifest HEAD 200 and no blob
GETs. A distinct fresh player volume lacked the save and changed setting.

Stopping only the test registry rejected another player's Play while the existing
viewer continued at 60 fps with progressing audio. Normal Front Desk Stop also
worked while the registry was unavailable. Restoring the registry allowed a
fresh player to launch. Earlier isolated cancellation, timeout, restart,
disk-pressure and coherent standalone rollback checks remain scoped to the
[previous rehearsal](nvidia-registry-followup.md); they were not all repeated
through this registered Front Desk deployment.

## Failures and limits

- The first disk-backed client pulled successfully but exceeded the node's
  15-second Docker create-command limit. A helper appeared after failure and
  remained Created; its ownership, timestamps and failed profile were retained.
  Removing only that stopped helper and retrying with a fresh RAM-backed client
  store reached Running. This workaround does not accept disk-backed cold-create
  reliability or late-helper cleanup. The failure is not attributed to NFS without
  further evidence.
- A diagnostic runtime containing the `b761a40` source-built streamer registered,
  but embedded offers failed with HTTP 400 (and a transient startup no-frame probe
  was never retried). Fixed in `96f9b10` (`turn_url::validate` now accepts `+` and
  `=` in Go `url.UserPassword` Base64 credentials) and verified via an OpenArena
  embedded TURN relay smoke; no published game image was replaced during this run.
- The initial New Game trial stayed black without producing a save while the
  viewer continued decoding. It was stopped and retained as an unresolved
  observation. Later fixture-based gameplay and the new-save reload passed;
  those do not establish the initial New Game path or its cause.
- The initial private TLS fixture was invalid for strict clients. It was corrected
  to a key-signing CA and a CA:false server leaf. Successful registration followed.
  This was a test setup error, not a published-runtime registration defect.

The full two-layout gate stays partial while those failures and the remaining
registered failure/rollback sequence are unresolved. This private same-host TURN
result does not accept the stopped public deployment, an external browser,
two-native-node writable NFS, clean native installation, Windows/WebKit, touch,
physical audibility, endurance or publishing.

## Evidence and cleanup

[Sanitized JSON](nvidia-witcher-samehost.json) records identities, hashes, media,
scope-specific results and cleanup. Private artifacts are under
`.local/nvidia-witcher-samehost-20261221/`. Complete synthetic profiles are
archived, source-compared and checksummed before test-store removal. The verified
installation copy is retained for unresolved follow-up; it occupies about 64 GB.
No production image, catalog, account, save or service was changed.

Both temporary engine/containerd pairs, all test services/applications, stores,
mounts and bridges were removed; `nfsd` returned to unloaded. The private sudo
file was deleted. Only the preexisting Portainer container remained running, and
repository health/catalog returned 200 with six entries. Status generation,
its 15 tests and diff whitespace validation passed.
