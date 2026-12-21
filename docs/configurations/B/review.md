# Configuration B — code review reconciliation

Initially reconciled on 2026-12-20 against `32fb291`, including player admission limiting
(`edfb544`) and centralized runtime registry preparation (`7ad74e4`/`32fb291`).
The original review covered `a5c9fd4..aea6b73`; its findings are reconciled below,
not assumed to describe current code unchanged. Active remediation and acceptance
are tracked in [STATUS.json](../../../STATUS.json). The latest local follow-up is
based on `26cdada` plus the working-tree changes described here.

**Code-review closure and runtime acceptance are separate.** All five remaining
production games passed AMD acceptance; The Witcher 3 was already accepted.
HoloCure has an explicit user-approved raw-save-hash exception because its upgrade
and settings persist. Cyberpunk reached playable Dogtown and passed save/reload;
no crash was reproduced. See the [AMD report](../../amd-five-validation.md) and
[machine-readable evidence](../../amd-five-validation.json). NVIDIA remains
separate. Public streaming acceptance was not rerun and remains partial.

## Local remediation follow-up — 2026-12-20

Local follow-ups close B1–B8 in code or the supplied service configuration,
plus redundant result lookups,
credential-dialog recovery and stale-login 401 handling. These changes do not
supersede the AMD runtime evidence or establish deployment acceptance. Production services were left untouched.

- Ownership-conflict reasons now survive the wire while private diagnostics remain
  sanitized. A real node/front-desk subprocess check verifies WSS delivery; the
  front-desk conflict-authorization regression verifies rejection.
- Registered workload creation binds direct HTTP to container loopback and omits
  port publication; standalone creation retains direct access. Generated Docker
  arguments are covered by tests. A disposable bridge-network check using the
  cached streamer binary confirmed loopback readiness, peer rejection and no
  published ports, with a successful standalone control. This was a listener test,
  not a full new game launch or outbound streamer-registration acceptance.
- Signaling uses a 45s write deadline around its 30s upstream timeout. SSE bounds
  each write to 10s, clears the deadline while idle, and exits on write/flush errors.
  Real HTTP acceptance with the ordinary 15s server deadline delivered a 16s offer,
  a heartbeat and a later terminal event.
- Credential rotation now owns task state in its dialog and checks authority state
  on reopen. Request expiry is fenced by the captured login token; GET coalescing
  also separates logins. Fresh browser sessions verified uncertain rotation
  recovery, old-login 401 suppression and current-login expiry.

Node and front-desk Go race tests, static checks, the front-desk build and focused
browser/media checks passed.
The broad browser suite now waits for finite entrance animations before checking
contrast, without suppressing accessibility rules. Preparing and explicit retry
checks pass once the preceding launch test completes instead of aborting during
its contrast scan. These were cascading test failures, not evidence of missing
Preparing support. Public/NVIDIA acceptance remains separate.

A second local follow-up also preserves healthy streamer/viewer state across
brief storage-read failures, while closing after five seconds without successful
authorization checks and enforcing revocation as soon as reads recover. Stop
rejections/expiry persist an exponential retry deadline (1s to 30s), verified
across reconnect and database reopen. Accepted Stop remains final. Play/Stop
admission survives a catalog or requested resnapshot after initial synchronization;
initial-sync fencing remains enforced. Valid persisted results suppress redundant
lookups on the current connection; reconnects still verify durable history.

The third local follow-up adds explicit proxy-IP trust and walks forwarded chains
from the trusted socket peer toward the first untrusted hop. Concurrent login
checks reserve allowance; only credential failures consume it. Successful logins
cannot reset IP failure buckets. Local reverse-proxy, spoofing and concurrency
checks cover these rules. The service unit now declares a dedicated unprivileged
identity, no capabilities and restricted devices. Its sysusers declaration was
checked in dry-run mode; unit directives were verified with disposable path
substitutions because the deployed binary path is absent locally. No system
account was created and no systemd service was installed or started.

Invalid retained-history snapshots now persist a fault and close without an
acknowledgement. Reconciliation preserves rejected/recoveryFault intent decisions.
Launch readiness still requires a fresh catalog, while attachment and workload
freshness require current inventory/connection state. Local HTTP/WSS checks cover
catalog outages, new-launch rejection and continued playback attachment, plus
rejection when inventory itself becomes stale. Existing production configuration
and deployment acceptance remain outside these fixes.

## Production findings

“Still present” means the mechanism remains in source. It does not establish that
the deployed configuration has exercised it. The initial reconciliation was read-only. Subsequent acceptance uses disposable
local subprocesses and labeled containers; production services and player volumes
remain untouched.

| ID | Disposition | Current evidence and remaining action |
| --- | --- | --- |
| B1 — HTTP write deadline | Fixed locally; deployment unverified | [stream handling](../../../front-desk/internal/server/stream.go) extends signaling deadlines and bounds individual SSE writes. A real-server 15s deadline regression delivers an offer after 16s and subsequent SSE heartbeat/termination. |
| B2 — direct container signaling | Fixed locally; deployment unverified | [Docker creation](../../../node-agent/internal/linuxhost/docker.go) binds registered workloads to loopback and omits publication. Argument regressions and a disposable real-streamer listener check passed; standalone access is preserved. Existing production containers were not changed. |
| B3 — proxy-wide login throttle | Fixed locally; proxy configuration required | [Login handling](../../../front-desk/internal/server/accounts.go) uses explicitly trusted proxy IPs, validates forwarding chains, reserves concurrent checks and charges credential failures only. [Proxy acceptance](../../../front-desk/internal/server/proxy_test.go) covers separate clients, spoofing and operational errors. Configure the deployed trust list and forwarding policy before acceptance. |
| B4 — ownership-conflict sentinel | Fixed locally | [WireCheck](../../../node-agent/internal/agent/protocol.go#L207) preserves the sentinel while sanitizing other diagnostics. Real node/front-desk WSS delivery and conflict-authorization checks passed. |
| B5 — command during catalog resync | Fixed locally | [Session admission](../../../node-agent/internal/upstream/session.go) distinguishes initial synchronization from mid-connection resnapshots. Play and Stop pass during both catalog-triggered and requested resync; initial-sync fencing remains tested. |
| B6 — service privileges | Fixed in supplied unit; deployment unverified | [Service unit](../../../front-desk/deploy/front-desk.service) declares User/Group, empty capabilities and private devices. [Deployment instructions](../../../front-desk/deploy/README.md) define account creation and private state/config ownership. Only directive verification and sysusers dry-run were performed; no account or service changes were applied. |
| B7 — rejected Stop retry churn | Fixed locally | [Delivery](../../../front-desk/internal/server/delivery.go) persists exponential retry deadlines after rejected/expired Stop, bounded to 30s. Local tests cover reconnect, database reopen, delayed retry and the same workload target. |
| B8 — repository read error tears down viewers | Fixed locally | [Streamer maintenance](../../../front-desk/internal/server/streamers.go) skips reconciliation on failed reads and permits up to five seconds of recovery. Local WSS/viewer checks cover recovery, revocation after recovery and closure on sustained outage. |

## Reliability and media

| Original finding | Disposition and current evidence |
| --- | --- |
| Global front-desk lock spans blocking work | Partly fixed locally: [authority replies](../../../front-desk/internal/server/socket.go) and [streamer handshakes](../../../front-desk/internal/server/streamers.go) release App.mu before socket I/O, with post-handshake authorization and replacement checks. Whole-state transactions and artwork persistence remain coupled to the lock; the [storage proposal](storage-retention-proposal.md) defines the larger refactor. |
| Serial Docker work makes inventory stale | Fixed locally: production [Run/Reconcile](../../../node-agent/internal/agent/manager.go#L269) schedules one runtime worker per workload, independently of inventory. A blocked-Stop acceptance verifies fresh inventory and another player’s admission. [GPU queries](../../../node-agent/internal/linuxhost/gpu.go#L65) now have independent 3s deadlines, including counter sampling. Shared asynchronous preparation is preserved. |
| Streamer setup cancellation and lock stalls | Fixed for cooperative setup waits and identified lock scopes: [setup](../../../streamer-agent/src/viewer_sessions.rs#L94) checks cancellation while waiting for its gate; capture consent, encoder probes and SDP/ICE promises observe cancellation. [Replacement](../../../streamer-agent/src/stream_session.rs#L770) releases the video lock before its first-frame wait; [Stop](../../../streamer-agent/src/stream_session.rs#L260) flushes the bus before waiting for the media writer. HTTP info/stats use blocking workers, and viewer info releases the registry lock before reading media. Native GNOME consent timeout and agent-shutdown cancellation passed on NVIDIA; registered viewer revocation and Windows remain unaccepted. Cancellation cannot preempt an arbitrary blocked native call. |
| Destructor poison/runtime assumptions | Fixed locally: [StreamSession teardown](../../../streamer-agent/src/stream_session.rs#L260) recovers poisoned locks; [GameConnection Drop](../../../streamer-agent/src/game_registration.rs#L247) tolerates poison and absence of a Tokio runtime. Exceptional native driver teardown remains platform-dependent. |
| Cold-start software encoder fallback and probe latency | Fixed locally: [encoder selection](../../../streamer-agent/src/stream_session.rs#L360) returns NotReady instead of selecting software while hardware probes remain unresolved. [Probe](../../../streamer-agent/src/pipeline.rs) observes errors/cancellation every 10ms rather than waiting out the full no-frame timeout. Explicit permanent hardware failures still permit the existing software fallback. |
| Missing explicit NACK/RTX configuration | Fixed locally: [answer setup](../../../streamer-agent/src/stream_session.rs#L916) enables do-nack on the video transceiver without adding queues or increasing jitter-buffer latency. Controlled-loss and loss-free release measurements are recorded in the local acceptance report. Historical public-route/gameplay freezes still require their own verification. |

## Browser and UI

| Original finding | Disposition and current evidence |
| --- | --- |
| Observer close/terminal race; PATCH timeout | Fixed locally: [session observer](../../../web-stream-client/headless/src/session-lifecycle.ts#L48) checks cancellation after responses/body decoding and bounds PATCH to 45s. Regressions cover pending terminal responses and stalled updates. |
| Workload polls overwrite terminal viewer reason | Fixed locally: [EmbeddedViewer](../../../front-desk/ui/src/EmbeddedViewer.tsx#L115) retains ended/failed state across failed-workload polls and allows a bounded 1s terminal-observation grace when the poll arrives first. Browser acceptance checks the terminal message across repeated failed polls. |
| “Browser playback isn't available” notice | Fixed: removed from current [Player.tsx](../../../front-desk/ui/src/Player.tsx). |
| Broken Tailwind controls, missing TooltipProvider, private cross-app imports | Fixed/superseded: [Tailwind import](../../../front-desk/ui/src/styles.css#L1), [local controls/hooks](../../../front-desk/ui/src/EmbeddedViewer.tsx#L24), and [TooltipProvider](../../../front-desk/ui/src/EmbeddedViewer.tsx#L224) replace the old integration. The viewer now has local input/settings/audio/stats controls; a shared package is an optional design decision. |
| Adapter error mangling and ICE/terminal-reason race | Fixed locally: [error adaptation](../../../front-desk/ui/src/api.ts#L208) tolerates malformed JSON and rewrites representation headers; postOffer preserves custom errors. [ICE failure](../../../web-stream-client/headless/src/stream-client.ts#L97) allows bounded terminal reconciliation; captureFailed observation retains its typed reason in regression coverage. |
| Rotate Credential uncertain-state lockout | Fixed locally: [dialog-owned task state](../../../front-desk/ui/src/admin.tsx) resets on reopen and checks authority state before retry. Focused browser acceptance passed. |
| Late 401 logs out replacement login; loose stream Location validation | Fixed locally: request expiry is fenced by the captured login token; [session URL validation](../../../front-desk/ui/src/api.ts#L236) requires the same-origin workload sessions route and a single valid session ID. Unrelated sibling endpoints are rejected. |
| Pending retry flicker/key deletion, hidden-tab fetch, endless cover retries | Fixed locally: [pending rows](../../../front-desk/ui/src/App.tsx#L203) stay visible during explicit retry; [keys](../../../front-desk/ui/src/api.ts#L121) survive 401/429 and account switches, with late results updating the originating account. Focus/visibility polling skips hidden documents. [Covers](../../../front-desk/ui/src/common.tsx#L212) stop after three retries. |
| Localhost-origin automatic muting | Fixed: [playback](../../../front-desk/ui/src/viewer/hooks.ts#L61) uses saved volume/mute preferences rather than front-desk origin. |
| Missing StrictMode and unused-code checks | Still absent in [main.tsx](../../../front-desk/ui/src/main.tsx) and [tsconfig](../../../front-desk/ui/tsconfig.json); these remain optional development hardening, not runtime acceptance blockers. |

## Protocol and hardening

| Original finding | Disposition and current evidence |
| --- | --- |
| Invalid snapshot acknowledged; recovery/rejected intent overwritten; Result not marked looked-up | Fixed locally: [snapshot handling](../../../front-desk/internal/server/socket.go) persists a validation fault and closes without ack; [reconcileIntents](../../../front-desk/internal/server/delivery.go) preserves durable fault/rejection decisions. Persisted available outcomes suppress redundant current-connection lookups; unavailable/failed writes retain recovery, and reconnects still verify history. |
| Catalog outage prevents stream attachment; post-enrollment read can lose token response | Fixed locally: catalog availability gates new launches separately from observation freshness. [Enrollment](../../../front-desk/internal/server/authority.go#L81) captures service identity within the committing transaction, avoiding a token-response read failure. Fault-injection coverage verifies the response. |
| Relative TURN-secret path; ping deadline arithmetic | Fixed locally: [path resolution](../../../front-desk/cmd/front-desk/main.go#L111) resolves state/UI/TURN secret paths beside the config file. Authority ping waits subtract the 15s interval from the 45s missing-pong budget, matching the shared contract. |
| Artwork validation/retry and HTTP-client/URL handling | Fixed locally: [downloads](../../../node-agent/internal/agent/artwork.go) decode bounded rasters; invalid bodies and terminal upload validation errors stop retrying for that connection. Temporary/authorization failures retry. [Publication](../../../node-agent/internal/upstream/publication.go) preserves configured CA/transport, refuses redirects and constructs URLs structurally. Streamer hashes acknowledged with 204 are not republished until reconnect. Local raster/TLS and reconnect regressions pass. |
| Forced-stop provenance lost across removal retry; close before cancel; permanent pause on protocol Error | Fixed locally: [Remove](../../../node-agent/internal/linuxhost/docker.go#L344) retains exit-code 137 evidence and manager persistence ORs forced status across retry/reopen. Session cancellation precedes graceful socket close. Only the shared unavailable Error code retries; unknown/protocol errors still pause, with local WSS coverage. |
| TURN URL validation, repeated SDP regex construction, reused handshake key | Fixed locally: [TURN validation](../../../streamer-agent/src/turn_url.rs) accepts only the escaped-credential IPv4/UDP contract before replacing a viewer; [SDP parsing](../../../streamer-agent/src/sdp.rs#L24) scans lines once and deduplicates payload mappings; every registration dial builds a fresh WebSocket handshake. Input and reconnect tests pass. |
| Terminal credentials retained, env-file location, catalog-token file validation | Fixed locally: [terminal transitions/load](../../../node-agent/internal/agent/manager.go#L250) prune only streamer secrets while retaining replay history. Docker env files live under private StateDir. [Private-file reads](../../../node-agent/internal/agent/private_file.go) bound size and validate regular-file type/mode before and after open for registry, catalog and upstream credentials. |
| Digest comparisons, Bearer prefix, revocation response ordering | Fixed locally: authority/CSRF checks use equalDigest, upload routes require Bearer, and streamer authentication precedes revoked-status disclosure for retained grants. Local HTTP/WSS checks cover these rules. |
| Asset directory listing and API nosniff | Fixed locally: [asset serving](../../../front-desk/internal/server/ui.go) rejects directory requests, and [Handler](../../../front-desk/internal/server/server.go) applies nosniff to all routes without replacing the ResponseWriter interfaces required by streaming. Local HTTP tests cover missing/directory assets and API responses. |
| Documentation says browser streaming is planned | Fixed in the lifecycle introduction and protocol implementation status. Full public acceptance remains separate. |

## Scaling and architecture

- **Still present:** whole-state SQLite reads/transaction cloning and row comparison
  ([store.go](../../../front-desk/internal/sqlstore/store.go)) and redundant codec parsing ([codec.go](../../../control-protocol/codec.go)).
  Idle upstream ticks now skip projection until changes or the publication deadline, and wire observation avoids cloning private workload details. SQL upserts now update indexed fields and per-connection pragmas survive connection replacement. Whole-state storage and Reconcile history cloning remain open. Reduce
  measured hot-path allocations and polling; host OOM attribution needs heap
  profiles and incident evidence.
- **Still present:** retained command/workload history and reconnect lookup costs
  ([delivery.go:153](../../../front-desk/internal/server/delivery.go#L153)). Retention
  remains a contract decision, tracked separately in STATUS; do not silently prune
  identity/replay protection.
- **Still present:** whole-world repository API
  ([types.go:94](../../../front-desk/internal/domain/types.go#L94)), historical query/scaling limitations. SQLite connection pragmas and indexed-column upserts now have local fixes with replacement-connection and account-rename regressions. Targeted
  queries would improve scaling and PostgreSQL adaptation; the old claim that
  PostgreSQL cannot implement the interface was too absolute.
- **Still present:** broad App ownership/locking, large session/runtime modules,
  response scraping between Rust signaling/HTTP, sparse structured operational
  logging. An operator investigation/backup/restore workflow for
  [recoveryFault](../../../front-desk/README.md#investigating-a-recovery-fault) is now documented; unconditional fault reset remains intentionally unavailable. Treat module
  decomposition as a scoped refactor proposal, not a prerequisite to every fix.

## Remaining priorities and verification limits

1. Accept deployed proxy trust, service identity/ownership and coordinated runtime
   cutover separately. Production services and player volumes were untouched.
2. Address the remaining front-desk blocking lock scopes, whole-state storage and
   history/reconnect scaling after profiling; retention needs an explicit contract.
3. Artwork validation/retry/client handling, version-change warnings, operator fault-recovery guidance and stale implementation-status introductions have local fixes. Bounded retention and the broader repository refactor remain proposed, not implemented.
4. Complete registered viewer-revocation and Windows/native driver cancellation,
   and repeat streaming acceptance on the public route. [NVIDIA checks](../../nvidia-validation.md)
   accept local gameplay, native portal consent timeout and agent-shutdown cancellation;
   [Approved native isolation/failure/rollback and same-host OpenArena checks](../../nvidia-registry-followup.md)
   passed; strict Witcher same-host acceptance remains blocked by installation storage.
   Keep two-node storage, endurance and resource-policy work in their own scopes.
   AMD runtime acceptance is complete, including the approved HoloCure exception.

The first twelve local remediation groups now cover enrollment/path handling,
browser lifecycle/retries, protocol/credential/HTTP hardening, node recovery,
asynchronous runtime mutation, media setup/teardown and retransmission. Local
Go race/vet, Rust test/Clippy, release builds, client builds and browser checks
are current verification, rather than the original review’s historical results.
The [local streaming acceptance report](../../local-streaming-acceptance.md)
records controlled-loss and loss-free measurement scope and limitations.
Six plugin/device-dependent Rust tests remain ignored in the default suite;
all six passed when enabled separately on NVIDIA. Native GNOME consent timeout
and shutdown cancellation passed; Windows live behavior and registered viewer
consent-revocation paths remain unaccepted.
Source closure, local measurement and deployed/public acceptance remain distinct.

Production access follow-up: both provided SSH endpoints are reachable. Repository
services are running; the public host’s existing HTTPS proxy and TURN containers
are stopped, so external public acceptance is blocked. No production service was
started or changed. Connection addresses and credentials remain outside tracked files.
