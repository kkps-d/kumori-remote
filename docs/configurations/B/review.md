# Configuration B — code review reconciliation

Reconciled on 2026-12-20 against `32fb291`, including player admission limiting
(`edfb544`) and centralized runtime registry preparation (`7ad74e4`/`32fb291`).
The original review covered `a5c9fd4..aea6b73`; its findings are reconciled below,
not assumed to describe current code unchanged. Active remediation and acceptance
are tracked in [STATUS.json](../../../STATUS.json).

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
the deployed configuration has exercised it. No infrastructure or running service
was accessed during this reconciliation.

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
| Global front-desk lock spans blocking work | Still present: [authority writes](../../../front-desk/internal/server/socket.go#L234), [WebSocket acceptance](../../../front-desk/internal/server/streamers.go#L122), and [artwork persistence](../../../front-desk/internal/server/artwork.go#L83). Narrow lock scopes without weakening generation fencing. |
| Serial Docker work makes inventory stale | Partly superseded: [image preparation](../../../node-agent/internal/agent/preparation.go#L34) is now shared, asynchronous and cancellable. Create/Start/Ready/Remove remain serial in [Reconcile](../../../node-agent/internal/agent/manager.go#L335). The [NVIDIA probe](../../../node-agent/internal/linuxhost/gpu.go#L64) still lacks its own timeout. Preserve asynchronous preparation while addressing remaining mutation stalls. |
| Streamer setup cancellation and lock stalls | Still present: [start_scoped](../../../streamer-agent/src/viewer_sessions.rs#L105) checks connection state around setup rather than cancelling native setup; [replace_video](../../../streamer-agent/src/stream_session.rs#L674) holds the video lock through its wait; [stop](../../../streamer-agent/src/stream_session.rs#L242) takes the media writer before teardown. Info/stats still synchronously acquire session/media locks ([http.rs:53](../../../streamer-agent/src/http.rs#L53), [viewer_sessions.rs:188](../../../streamer-agent/src/viewer_sessions.rs#L188)). Measure actual stalls; the old claim that Stop always waits 200ms is too absolute. |
| Destructor poison/runtime assumptions | Still present: [StreamSession stop/Drop](../../../streamer-agent/src/stream_session.rs#L242) unwraps its media lock; [GameConnection Drop](../../../streamer-agent/src/game_registration.rs#L238) unwraps ownership and unconditionally spawns blocking work. Harden exceptional teardown. |
| Cold-start software encoder fallback and probe latency | Still possible: [encoder selection](../../../streamer-agent/src/stream_session.rs#L325) only returns NotReady if no default exists; [probe](../../../streamer-agent/src/pipeline.rs#L232) waits before inspecting errors. A current production fallback was not demonstrated; AMD hardware-encoder acceptance does not prove this race absent. |
| Missing explicit NACK/RTX configuration | Still present: [answer setup](../../../streamer-agent/src/stream_session.rs#L341) has no explicit do-nack configuration. [Measured loss-associated freezes](../../../streamer-agent/docs/gameplay-hitching.md) remain evidence of a delivery problem, not proof of every reported hitch's cause. Validate any repair under controlled sparse loss. |

## Browser and UI

| Original finding | Disposition and current evidence |
| --- | --- |
| Observer close/terminal race; PATCH timeout | Still present: [session-lifecycle.ts:50](../../../web-stream-client/headless/src/session-lifecycle.ts#L50) excludes PATCH from the built-in timeout and may construct an ended error without terminal metadata after close. |
| Workload polls overwrite terminal viewer reason | Still present with changed UX: [EmbeddedViewer:103](../../../front-desk/ui/src/EmbeddedViewer.tsx#L103) closes stopped workloads, while failed workloads repeatedly disconnect as workload objects change. Preserve meaningful terminal errors. |
| “Browser playback isn't available” notice | Fixed: removed from current [Player.tsx](../../../front-desk/ui/src/Player.tsx). |
| Broken Tailwind controls, missing TooltipProvider, private cross-app imports | Fixed/superseded: [Tailwind import](../../../front-desk/ui/src/styles.css#L1), [local controls/hooks](../../../front-desk/ui/src/EmbeddedViewer.tsx#L24), and [TooltipProvider](../../../front-desk/ui/src/EmbeddedViewer.tsx#L224) replace the old integration. The viewer now has local input/settings/audio/stats controls; a shared package is an optional design decision. |
| Adapter error mangling and ICE/terminal-reason race | Still present: [JSON error adaptation](../../../front-desk/ui/src/api.ts#L189), [postOffer catch](../../../web-stream-client/headless/src/streamer-agent-connection.ts#L339), and [ICE state handling](../../../web-stream-client/headless/src/stream-client.ts#L97). Preserve actionable server errors and allow terminal status reconciliation. |
| Rotate Credential uncertain-state lockout | Fixed locally: [dialog-owned task state](../../../front-desk/ui/src/admin.tsx) resets on reopen and checks authority state before retry. Focused browser acceptance passed. |
| Late 401 logs out replacement login; loose stream Location validation | Login expiry fixed locally: [request](../../../front-desk/ui/src/api.ts) captures the token and separates coalesced reads by login. Browser checks cover old and current 401s. Loose sibling-route Location validation remains open. |
| Pending retry flicker/key deletion, hidden-tab fetch, endless cover retries | Still present: [pending rows](../../../front-desk/ui/src/App.tsx#L203), [4xx key deletion](../../../front-desk/ui/src/api.ts#L153), [visibility handler](../../../front-desk/ui/src/api.ts#L90), [cover retries](../../../front-desk/ui/src/common.tsx#L211). |
| Localhost-origin automatic muting | Fixed: [playback](../../../front-desk/ui/src/viewer/hooks.ts#L61) uses saved volume/mute preferences rather than front-desk origin. |
| Missing StrictMode and unused-code checks | Still absent in [main.tsx](../../../front-desk/ui/src/main.tsx) and [tsconfig](../../../front-desk/ui/tsconfig.json); these remain optional development hardening, not runtime acceptance blockers. |

## Protocol and hardening

| Original finding | Disposition and current evidence |
| --- | --- |
| Invalid snapshot acknowledged; recovery/rejected intent overwritten; Result not marked looked-up | Fixed locally: [snapshot handling](../../../front-desk/internal/server/socket.go) persists a validation fault and closes without ack; [reconcileIntents](../../../front-desk/internal/server/delivery.go) preserves durable fault/rejection decisions. Persisted available outcomes suppress redundant current-connection lookups; unavailable/failed writes retain recovery, and reconnects still verify history. |
| Catalog outage prevents stream attachment; post-enrollment read can lose token response | Catalog coupling fixed locally: [observation readiness](../../../front-desk/internal/server/authority.go) permits attachment and fresh workload projections during catalog outages while new launches remain blocked. Post-enrollment read/token-response failure remains open in [enroll](../../../front-desk/internal/server/authority.go). |
| Relative TURN-secret path; ping deadline arithmetic | Still present: [path resolution](../../../front-desk/cmd/front-desk/main.go#L60) excludes TURN secret; [front-desk ping](../../../front-desk/internal/server/socket.go#L158) and [node ping](../../../node-agent/internal/upstream/session.go#L127) retain the extra interval. Reconcile documented and actual deadline semantics. |
| Artwork validation/retry and HTTP-client/URL handling | Still present: [artwork download](../../../node-agent/internal/agent/artwork.go#L29) checks size but not raster/dimensions; [publisher](../../../node-agent/internal/upstream/artwork.go#L25) retries failures and constructs its own client. [Streamer publication](../../../node-agent/internal/upstream/streamers.go#L18) also bypasses the configured client and rewrites schemes with string replacement. |
| Forced-stop provenance lost across removal retry; close before cancel; permanent pause on protocol Error | Still present: [Remove](../../../node-agent/internal/linuxhost/docker.go#L344), [session defer](../../../node-agent/internal/upstream/session.go#L22), [Error handling](../../../node-agent/internal/upstream/session.go#L266). |
| TURN URL validation, repeated SDP regex construction, reused handshake key | Still present: [TURN input](../../../streamer-agent/src/game_signaling.rs#L59), [SDP parsing](../../../streamer-agent/src/sdp.rs#L26), [request reuse](../../../streamer-agent/src/game_registration.rs#L86). Bound and validate inputs; build a fresh handshake per dial. |
| Terminal credentials retained, env-file location, catalog-token file validation | Still present: [terminal transition](../../../node-agent/internal/agent/manager.go#L440), [temporary env file](../../../node-agent/internal/linuxhost/docker.go#L302), [catalog token load](../../../node-agent/cmd/node-agent/main.go#L90). |
| Digest comparisons, Bearer prefix, revocation response ordering | Still present: [authority comparison](../../../front-desk/internal/server/socket.go#L39), [CSRF comparison](../../../front-desk/internal/server/server.go#L171), [registration authorization](../../../front-desk/internal/server/streamers.go#L51), [revocation ordering](../../../front-desk/internal/server/streamers.go#L89), [artwork authorization](../../../front-desk/internal/server/artwork.go#L53). |
| Asset directory listing and API nosniff | Still present: [UI asset serving](../../../front-desk/internal/server/ui.go#L21) uses the file server with immutable caching; nosniff is set in the UI handler rather than globally for API/proxy responses. |
| Documentation says browser streaming is planned | Still stale in [lifecycle introduction](README.md#L3) and [protocol implementation status](node-protocol.md#L509). Implementation exists; full public acceptance remains separate. |

## Scaling and architecture

- **Still present:** whole-state SQLite reads/transaction cloning and row comparison
  ([store.go:88](../../../front-desk/internal/sqlstore/store.go#L88)), idle node
  observation cloning ([session.go:297](../../../node-agent/internal/upstream/session.go#L297)),
  repeated HTTP grant publication ([streamers.go:13](../../../node-agent/internal/upstream/streamers.go#L13)),
  redundant codec parsing ([codec.go](../../../control-protocol/codec.go)), and
  header JSON round-trips ([socket.go:226](../../../front-desk/internal/server/socket.go#L226)).
  Reconcile still clones historical workloads before skipping terminals. Reduce
  measured hot-path allocations and polling; host OOM attribution needs heap
  profiles and incident evidence.
- **Still present:** retained command/workload history and reconnect lookup costs
  ([delivery.go:153](../../../front-desk/internal/server/delivery.go#L153)). Retention
  remains a contract decision, tracked separately in STATUS; do not silently prune
  identity/replay protection.
- **Still present:** whole-world repository API
  ([types.go:94](../../../front-desk/internal/domain/types.go#L94)), connection-local
  SQLite pragmas ([store.go:44](../../../front-desk/internal/sqlstore/store.go#L44)),
  and upserts updating JSON without indexed columns
  ([store.go:159](../../../front-desk/internal/sqlstore/store.go#L159)). Targeted
  queries would improve scaling and PostgreSQL adaptation; the old claim that
  PostgreSQL cannot implement the interface was too absolute.
- **Still present:** broad App ownership/locking, large session/runtime modules,
  response scraping between Rust signaling/HTTP, sparse structured operational
  logging and no explicit recovery workflow for
  [recoveryFault](../../../front-desk/internal/server/delivery.go#L13). Treat module
  decomposition as a scoped refactor proposal, not a prerequisite to every fix.

## Remaining priorities and verification limits

1. B1–B8 have local fixes; deployed proxy trust, service identity/ownership and
   runtime cutover still need their own acceptance. Production was untouched.
2. Address enrollment token-response failure, secret-path resolution, remaining
   protocol/input validation and browser lifecycle/hardening findings.
3. Address lock stalls, polling/allocation costs, media cancellation and remaining
   browser lifecycle errors. Validate loss recovery independently of gameplay acceptance.
4. Keep NVIDIA validation, external-browser public acceptance, two-node storage,
   endurance and resource-policy work in their existing separate scopes. AMD
   runtime refresh is complete and must not be reopened by this review.

Player admission now limits player API launches to one active game
([intents.go:110](../../../front-desk/internal/server/intents.go#L110)); admin/local
activity is accounted for but those paths are not globally restricted by that rule.
Registry launches now use authenticated digest checks and durable Preparing with
shared cancellable downloads and restart recovery
([preparation.go](../../../node-agent/internal/agent/preparation.go),
[registry.go](../../../node-agent/internal/agent/registry.go)). These changes do not
close unrelated protocol or runtime-mutation findings.

The original review reported Go race/vet, Rust test/Clippy and browser suites green
at its historical baseline. Those results are not current-main verification.
During reconciliation, STATUS validation and AMD JSON parsing passed, as did
selected preparation/cancellation/restart tests. Player-limit and registry HTTP
tests were blocked by sandbox restrictions on loopback listeners. No full suite,
production configuration, public streaming or live failure-injection rerun was
performed. Source presence, measured impact and accepted runtime behavior must
remain distinct.
