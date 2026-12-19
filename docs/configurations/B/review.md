# Configuration B — Deep Code Review

> [!NOTE]
> **Scope & Live Verification Baseline (2026-12-19)**
> Reviewed commits `a5c9fd4..aea6b73` (~26.5k LOC across `control-protocol`, `node-agent`, `front-desk`, `front-desk/ui`, `web-stream-client`, and `streamer-agent`) against the [Configuration B lifecycle contract](README.md), [Execution authority protocol v1](node-protocol.md), and [Game-service WebSocket signaling](../../../streamer-agent/docs/game-signaling.md).
>
> All automated suites were executed live and **passed** on this checkout:
> - **Go (`-race` + `go vet`)**: `control-protocol`, `node-agent` (4 packages), and `front-desk` (3 packages) — all green, zero data races.
> - **Rust (`cargo test` + `cargo clippy --all-targets`)**: 128 passed (6 GStreamer-plugin-gated ignored), 0 clippy warnings.
> - **TypeScript / Browser**: `web-stream-client` (139 tests), `front-desk` `oxfmt --check` + `tsc --noEmit` + Vite build, and Playwright + axe-core browser suite (8/8 tests).

---

## 1. TL;DR — What Has Been Implemented

Configuration B delivers an end-to-end single-node, multi-user cloud game streaming deployment where a standalone Linux Docker host sits behind NAT/CGNAT and connects outbound to a publicly reachable `front-desk`, while browsers stream video/audio/input exclusively over TURN relay:

```mermaid
flowchart LR
    Browser["Browser (front-desk/ui + web-stream-client)"]
    Caddy["Caddy TLS Reverse Proxy"]
    FD["front-desk (Go + SQLite)"]
    TURN["coturn Relay (IPv4 UDP)"]
    NA["node-agent (Go daemon + CLI/TUI)"]
    CR["container-repository (HTTP + NFS 4.2)"]
    SA["streamer-agent (Rust + GStreamer in Docker)"]

    Browser -- "HTTPS Cookie + CSRF + SSE" --> Caddy
    Caddy -- "HTTP 127.0.0.1:8080" --> FD
    Browser <-- "WebRTC ICE relay-only" --> TURN
    TURN <-- "WebRTC ICE relay-only" --> SA
    NA -- "Outbound WSS (kumori.authority.v1) + HTTP PUT artwork/streamers" --> Caddy
    SA -- "Outbound WSS (/api/agents/connect/{id})" --> Caddy
    NA -- "HTTP catalog/artwork + Docker CLI + NFS" --> CR
    NA -- "Docker create/start/exec/stop/rm" --> SA
```

| Module | What Was Built |
| --- | --- |
| [`control-protocol`](../../../control-protocol/types.go) | Shared Go wire types, strict JSON frame validator/codec (`kumori.authority.v1`, 1 MiB frames, 256 KiB pages, 32 MiB snapshots, duplicate-key and nesting-depth checks), and 20 golden fixtures. |
| [`node-agent`](../../../node-agent/README.md) | Standalone Linux daemon, Unix-socket CLI, and 4-tab Bubble Tea v2 TUI. Manages durable JSON state v4 (`flock`-locked), per-`(userId, softwareId)` exclusion, named player/NFS Docker volumes, AMD/NVIDIA GPU pass-through & metrics, catalog refresh/revision hashing, bounded FIFO admission with connection-generation fencing, outbound management WSS, cover artwork upload, and per-workload 256-bit streamer credential generation & digest publication. |
| [`front-desk`](../../../front-desk/README.md) | Single-authority Go backend backed by WAL SQLite (`modernc.org/sqlite`, schema v4). Implements Argon2id local accounts, 8h cookie sessions + CSRF, admin & player HTTP APIs with `Idempotency-Key` outbox, single-authority WSS enrollment/fencing/snapshot ingestion/command recovery, content-deduplicated cover artwork storage, persistent streamer grant/revocation tombstones, authenticated streamer WSS multiplexing, per-viewer session isolation + SSE, and coturn REST HMAC-SHA1 TURN credential minting. |
| [`front-desk/ui`](../../../front-desk/ui/src/App.tsx) & [`web-stream-client`](../../../web-stream-client/headless/src/streamer-agent-connection.ts) | React 19 + Cirrus (`@kumori/ui`) SPA with player library/launch/stop, operator console (overview, accounts, backend enrollment/rotation, workloads), `sessionStorage` idempotent retry banner, and embedded relay-only WebRTC viewer. `web-stream-client` adds 90s capture-readiness `503 Retry-After: 1` retries and pluggable authenticated `request` / `validateSessionUrl` hooks. |
| [`streamer-agent`](../../../streamer-agent/src/game_registration.rs) | Outbound authenticated WSS registration with backoff/pause, generation-fenced teardown, up to 16 concurrent signaling requests, `StartError::NotReady` (`503`), source-preserving Linux live frame-rate updates (`IDLE` pad probe), and a media-ownership `RwLock` lease refactor that flushes WebRTC before audio-worker teardown. |

**Bottom line:** The **protocol thinking and security posture** are unusually strong for a v1 — especially around fencing, durable intent vs. observation separation, secret handling, and test depth. However, several **production-only bugs** (invisible to unit/Playwright tests), **severe polling/allocation loops** (a plausible contributor to the host OOM pressure mentioned in [WORK.md](../../../WORK.md#L15), though unverified without heap profiles or incident logs), a **cross-container signaling exposure**, and a **half-wired UI/media integration** need to be addressed before treating Configuration B as production-ready.

---

## 2. The Good

1. **Principled Distributed-Systems Semantics**
   - Clear separation of identities (`accountId` vs. `playerId` vs. `authorityId` vs. `workloadId` vs. `commandId` vs. `sessionId`), with `front-desk` owning launch intent and `node-agent` owning execution truth.
   - Durable `SentAt` persistence before wire write ([delivery.go](../../../front-desk/internal/server/delivery.go#L268-L303)), serial FIFO `admissionMu` making `lookup` a true barrier behind catalog I/O ([commands.go](../../../node-agent/internal/agent/commands.go#L63-L136), [protocol.go](../../../node-agent/internal/agent/protocol.go#L122-L159)), and commit-time connection fencing in `node-agent` prevent delayed retries from resurrecting cancelled workloads.
   - `link.attachment` + `link.terminals` cleanly close the race where `sessionEnded` arrives over WS before the HTTP `POST /offer` commits ([streamers.go](../../../front-desk/internal/server/streamers.go#L177-L184), [stream.go](../../../front-desk/internal/server/stream.go#L298-L353)).

2. **Strong Cryptographic & Secret-Hygiene Discipline**
   - Argon2id (`m=65536, t=3, p=4`, 16-byte random salt, `subtle.ConstantTimeCompare`), bounded hashing concurrency (`cap 2`), dummy-hash verification against username enumeration, 256-bit random tokens stored exclusively as SHA-256 digests, and per-session CSRF + `HttpOnly`/`SameSite=Lax`/`Secure` cookies ([auth.go](../../../front-desk/internal/domain/auth.go#L25-L62), [accounts.go](../../../front-desk/internal/server/accounts.go#L80-L141)).
   - `upstream.ReadCredential` checks both `os.Stat` and `file.Stat` (TOCTOU protection), mode `0600`, regular file, and size bounds while stripping OS paths from errors ([client.go](../../../node-agent/internal/upstream/client.go#L39-L63)).
   - Streamer secrets stay out of workload models, management frames, Docker labels, and CLI `argv` (injected via mode-`0600` `--env-file`), and `GAME_STREAM_*` / `CONTAINERZ_AGENT_*` / `ENABLE_SSH` / `LD_PRELOAD` are blocked in catalog definitions ([catalog.go](../../../node-agent/internal/agent/catalog.go#L141-L143), [docker.go](../../../node-agent/internal/linuxhost/docker.go#L301-L313)).
   - `streamRequest` captures the login's `csrf` token per viewer mount, sets `redirect: "error"`, and validates `Location` before storing `sessionUrl` ([api.ts](../../../front-desk/ui/src/api.ts#L172-L211), [streamer-agent-connection.ts](../../../web-stream-client/headless/src/streamer-agent-connection.ts#L205-L210)).

3. **Clean Platform Boundaries & Crash-Safe Local Storage**
   - `node-agent`'s `agent.Manager` is completely decoupled from Linux/Docker behind narrow interfaces (`Runtime`, `Catalog`, `Monitor`, `Persistence`), and `linuxhost.Store` uses `flock` + `CreateTemp` → `Sync` → `Rename` → `dir.Sync()` with fail-closed `storageError` ([store.go](../../../node-agent/internal/linuxhost/store.go#L20-L88)).
   - Helper containers (`-prepare`) carry workload ownership labels so interrupted launches are safely recovered by `Remove` ([docker.go](../../../node-agent/internal/linuxhost/docker.go#L233-L264)).

4. **Thoughtful GStreamer Teardown & Live-Update Engineering**
   - Separating retained `StreamSession` metadata from live `SessionMedia` behind an `RwLock` lease prevents slow observers from pinning PipeWire/GPU resources, and flushing `webrtcbin` (`FlushStart`) before `pipeline.set_state(Null)` and `audio.join()` resolves the cancelled-offer teardown deadlock ([stream_session.rs](../../../streamer-agent/src/stream_session.rs#L140-L256)).
   - Linux rate-only updates using an `IDLE` probe on `videorate`'s upstream peer avoid PipeWire renegotiation and keep the encoder/capture live ([capture.rs](../../../streamer-agent/src/platform/linux/capture.rs#L198-L228)).
   - Dekker-ordered generation fencing in `GameConnection` (`owned.insert` → `connected.load(SeqCst)` paired with `connected.store(false, SeqCst)` → `owned.iter()`) cleanly isolates direct and replacement sessions ([game_registration.rs](../../../streamer-agent/src/game_registration.rs#L208-L245)).

5. **Impressive Verification Depth & Accessibility**
   - Real-service integration tests, race-detector cleanliness, Playwright + axe-core checks across light/dark/mobile viewports, and real GStreamer pipeline unit tests cover many subtle state-machine invariants.

---

## 3. The Bad — Verified Bugs, Security Issues & Contract Violations

### 3.1. Critical Production & Security Bugs

| # | Issue | Where | Impact & Mechanism |
| --- | --- | --- | --- |
| **B1** | **`http.Server.WriteTimeout = 15s` breaks SSE delivery and >15s offers in production** | [main.go](../../../front-desk/cmd/front-desk/main.go#L98), [stream.go](../../../front-desk/internal/server/stream.go#L384-L421) | `WriteTimeout` is a hard per-request deadline from header read. `streamEvents` sends its first keepalive at 15s and fails silently (write errors at L402/L415 are discarded), leaving the handler stuck/spinning while breaking `sessionEnded` delivery after 15s (active WebRTC media is not directly torn down, and `EventSource` reconnect/status fallback can mitigate drops if the connection closes). Meanwhile `POST /offer` allows 30s (`streamRequest`), and Caddy sets `response_header_timeout 120s`; any offer taking 15–30s fails to write HTTP 201 *after* committing `a.viewers[id]` and replacing the prior viewer, stranding an active WebRTC session. Invisible to tests because `httptest.NewServer` uses `WriteTimeout: 0`. |
| **B2** | **Cross-container unauthenticated stream/input hijack on shared Docker `bridge`** | [docker.go](../../../node-agent/internal/linuxhost/docker.go#L269-L286), [start-streamer.sh](../../../container-repository/images/streamer/start-streamer.sh#L50) | Every game container launches on Docker's default shared `--network bridge` (where inter-container communication is enabled) with `CONTAINERZ_AGENT_BIND_ADDRESS=0.0.0.0`, port `8080`, AND `--publish 127.0.0.1::8080/tcp` even when Configuration B outbound WSS registration is active. Any compromised game process in Player A's container can connect directly to `http://<playerB-container-ip>:8080/offer` with zero authentication, hijack Player B's stream, and inject mouse/keyboard input. |
| **B3** | **Global login DoS behind Caddy reverse proxy** | [accounts.go](../../../front-desk/internal/server/accounts.go#L53-L79), [Caddyfile.example](../../../front-desk/deploy/Caddyfile.example#L1-L8) | Behind Caddy on `127.0.0.1:8080`, every internet client has `r.RemoteAddr == 127.0.0.1:<port>`. Rate-limiting on `"ip:" + ip` means **15 failed logins from any single internet IP lock out all users and admins globally for 15 minutes** (and any legitimate login deletes `ip:127.0.0.1`, resetting an attacker's counter). Failures are also charged before checking `a.hashing` capacity or DB errors. |
| **B4** | **`WireCheck` destroys `InventoryOwnershipConflictReason`, disabling fail-closed conflict enforcement** | [protocol.go](../../../node-agent/internal/agent/protocol.go#L201-L209), [observations.go](../../../node-agent/internal/agent/observations.go#L36), [streamers.go](../../../front-desk/internal/server/streamers.go#L111) | `Manager.Reconcile` sets `protocol.InventoryOwnershipConflictReason`, which [types.go](../../../control-protocol/types.go#L15-L17) explicitly documents as a wire sentinel. `WireCheck` routes it through `safeDetail()` and replaces it with `"details available in local node status"`. Consequently, `front-desk`'s HTTP `409` fail-closed check on container ownership conflicts is dead code in real deployments. |
| **B5** | **Mid-connection catalog refresh permanently pauses `node-agent` if a command is in flight** | [session.go](../../../node-agent/internal/upstream/session.go#L240-L243), [client.go](../../../node-agent/internal/upstream/client.go#L131-L137) | When a routine 30s catalog refresh sees a new revision (`session.go:326-329`), `startSnapshot()` sets `phase = "preparing"` before notifying `front-desk`. Any Play/Stop already in flight hits `phase != "ready" && phase != "publishing_fresh"` and returns `invalid(...)` (`pause: true`), permanently halting remote management until manual daemon restart. |
| **B6** | **`front-desk.service` runs as `root`** | [front-desk.service](../../../front-desk/deploy/front-desk.service#L6-L17) | No `User=` or `Group=` is configured, so the internet-facing Go server executes as UID `0` with default capabilities. |
| **B7** | **Unthrottled retry loop writing permanent `Stop` commands to SQLite under repeated rejection** | [delivery.go](../../../front-desk/internal/server/delivery.go#L234-L274) | Any `Stop` rejected with a code other than `WorkloadNotFound` (e.g., `NodeUnavailable` or `CommandExpired`) marks `command.Finished = true` (`delivery.go:71-80`) while leaving `intent.Status = "pendingStop"`. With zero backoff, `pump()` mints and persists a new `Stop` command every 200ms (up to 5 persistent SQLite rows/sec) for as long as the workload remains non-terminal and the node keeps rejecting `Stop`. |
| **B8** | **Transient SQLite read error disconnects the affected streamer and kills its active viewers** | [streamers.go](../../../front-desk/internal/server/streamers.go#L147-L155), [streamers.go](../../../front-desk/internal/server/streamers.go#L220-L229) | In the 100ms ticker, if `a.repo.Read(ctx)` returns an error, `state` is the zero-value `domain.State{}` (`Authority: nil`, `Sessions: nil`). Line 225 still calls `a.reconcileViewers(state, link)`—terminating every active viewer on that link (`userDisconnected`) and sending `stop` commands—and lines 227–229 then return on `err != nil`, closing the streamer socket and triggering `endLinkViewers(link, "connectionLost")` in the `defer`. |

### 3.2. High-Severity Reliability, Concurrency & Media Bugs

- **Global `App.mu` held across blocking network I/O and 5 MiB SQLite `fsync`s (`front-desk`)**:
  - `authorityLink.receive` holds `a.mu.Lock()` across `l.write(...)` with a 5s write timeout ([socket.go](../../../front-desk/internal/server/socket.go#L234-L327)).
  - `connectStreamer` holds `a.mu.Lock()` across `websocket.Accept(w, r, nil)` ([streamers.go](../../../front-desk/internal/server/streamers.go#L122-L145)).
  - `uploadArtwork` holds `a.mu.Lock()` across `PutArtwork` writing up to 5 MiB with `synchronous=FULL` ([artwork.go](../../../front-desk/internal/server/artwork.go#L83-L85)).
- **Serial blocking Docker calls in `Reconcile` cause false node-wide staleness (`node-agent`)**:
  - `m.observed` is updated once before looping synchronously over all workloads ([manager.go](../../../node-agent/internal/agent/manager.go#L281-L429)). With default `ReconcileSeconds=2` (6s staleness threshold, `manager.go:190`) and `StopSeconds=15`, any graceful stop >6s or slow NFS probe flips `Inventory.Ready` to `false`, rejecting unrelated users' launches with `nodeUnavailable` and blocking new viewer attachments.
  - Additionally, `Docker.gpu` invokes `nvidia-smi` with **no timeout** on launch paths ([gpu.go](../../../node-agent/internal/linuxhost/gpu.go#L64), [docker.go](../../../node-agent/internal/linuxhost/docker.go#L134)), so a wedged driver freezes `Reconcile` permanently.
- **Uncancelled in-flight setup & lock stalls in `streamer-agent`**:
  - Violates [game-signaling.md](../../../streamer-agent/docs/game-signaling.md#L116-L117): `ViewerSessions::start_scoped` checks `connected` only before and after `StreamSession::start`, never during it ([viewer_sessions.rs](../../../streamer-agent/src/viewer_sessions.rs#L94-L154)). A dropped WS leaves dead setup holding `self.setup` and `self.teardown` for 10–30s, starving replacement offers and blowing `main.rs`'s 2s shutdown budget.
  - `replace_video()` holds `self.video` across `recv_timeout(10s)`, stalling `watch_bus` ([stream_session.rs](../../../streamer-agent/src/stream_session.rs#L674-L716)); `StreamSession::stop()` always waits up to 200ms on `watch_bus` because the bus isn't flushed before `media.write()` ([stream_session.rs](../../../streamer-agent/src/stream_session.rs#L242-L250)).
  - `start_scoped` calls `session.stop()` while holding `self.state` ([viewer_sessions.rs](../../../streamer-agent/src/viewer_sessions.rs#L140-L147)), and `http::info` / `http::stats` run synchronously on Tokio async worker threads acquiring `self.state` → `media.read()` → `input.backend` ([http.rs](../../../streamer-agent/src/http.rs#L53-L61)).
  - `stream_session.rs` and `game_registration.rs` use `.unwrap()` on locks inside `Drop` ([stream_session.rs](../../../streamer-agent/src/stream_session.rs#L246-L255), [game_registration.rs](../../../streamer-agent/src/game_registration.rs#L240)), risking double-panic `SIGABRT`, and `Drop for GameConnection` calls `tokio::task::spawn_blocking` unconditionally.
  - **Silent CPU `x264` fallback on cold start**: if a hardware encoder (`va`/`nvenc`) hits transient `ProbeError::NoData` while capture warms up and `x264` succeeds 100ms later, `encoders.default()` is `Some("x264")`, bypassing `StartError::NotReady` (`503`) and starting the session on CPU software encoding ([encoders.rs](../../../streamer-agent/src/encoders.rs#L199), [stream_session.rs](../../../streamer-agent/src/stream_session.rs#L327)). Also `probe_first_buffer_status()` waits a full 2s timeout before checking the bus for immediate errors ([pipeline.rs](../../../streamer-agent/src/pipeline.rs#L232-L244)).
- **Browser / Headless Client Bugs**:
  - **`TypeError` crash in `observeSession.read()`**: if `close()` aborts `lifetime.signal` while a `404` or `state: "ended"` response is in flight, `finish()` returns early leaving `terminal === undefined`, and line 69 throws `new SessionEndedError(undefined!)` ([session-lifecycle.ts](../../../web-stream-client/headless/src/session-lifecycle.ts#L54-L69)).
  - **`EmbeddedViewer` clobbers ended-session reasons with `"idle"` once a workload stops/fails**: when `workload.desired === "stopped"` or `workload.state`/`status` is `"stopped"`/`"failed"`, every 2s workload poll gives a new `workload` reference and re-runs `disconnect()`, resetting `state.status` to `"idle"` and wiping out terminal messages like `"agentShutdown"` or `"captureFailed"` ([EmbeddedViewer.tsx](../../../front-desk/ui/src/EmbeddedViewer.tsx#L71-L78)).
  - **Stale notice in `MyGames`**: unconditionally renders *"Browser playback isn't available yet. Use the local viewer on the game host to play."* right underneath the working **"Open stream"** button ([Player.tsx](../../../front-desk/ui/src/Player.tsx#L409-L453)).
  - **Broken Tailwind styling & missing `<TooltipProvider>` in `EmbeddedViewer`**: imports `StreamSettingsPicker` and `InputMenu` from `web-stream-client/ui/src`, which rely on Tailwind classes (`animate-spin`, `text-destructive`, `grid gap-1.5`, `w-full`, etc.) that do not exist in `front-desk/ui` ([EmbeddedViewer.tsx](../../../front-desk/ui/src/EmbeddedViewer.tsx#L12-L13), [main.tsx](../../../front-desk/ui/src/main.tsx#L6-L10)).
  - **`streamRequest` & `postOffer` error mangling**: `response.json()` has no `.catch()`, copies JSON `Content-Type`/`Content-Length` onto a plain-text body, and `postOffer` catches *any* adapter error (including `"Your session ended"`) and rewrites it to `"Couldn't reach the streamer agent at <host>..."` ([api.ts](../../../front-desk/ui/src/api.ts#L189-L195), [streamer-agent-connection.ts](../../../web-stream-client/headless/src/streamer-agent-connection.ts#L339-L349)).
  - **ICE `failed`/`closed` races SSE `sessionEnded`**: unlike `"disconnected"`, `"failed"`/`"closed"` immediately teardown SSE and send `DELETE` before the 100ms front-desk SSE ticker delivers the true end reason ([stream-client.ts](../../../web-stream-client/headless/src/stream-client.ts#L97-L100)).
  - **Permanent UI lockout on Rotate Credential uncertain failure**: `useTask()` lives in `Backend` instead of the modal, so `task.uncertain` never clears when reopening the modal ([admin.tsx](../../../front-desk/ui/src/admin.tsx#L606-L643)).

### 3.3. Medium-Severity Bugs, Security Hardening & Contract Gaps

- **Protocol & state-machine edge cases (`front-desk` & `node-agent`)**:
  - `SnapshotEnd` sends `snapshot.ack` even when `validateObservation` fails, causing continuous resync loops ([socket.go](../../../front-desk/internal/server/socket.go#L263-L283)); `reconcileIntents` overwrites `recoveryFault` and `rejected` intent statuses ([delivery.go](../../../front-desk/internal/server/delivery.go#L86-L121)).
  - `front-desk` never sets `l.lookedUp[id] = true` on `*protocol.Result`, triggering a redundant `lookup` 15s after every single successful command ([socket.go](../../../front-desk/internal/server/socket.go#L334-L335), [delivery.go](../../../front-desk/internal/server/delivery.go#L167)).
  - `App.ready()` couples `CatalogStatus.Available` into `streamReady` and workload `stale`, so a >90s LAN repository outage prevents players from opening/reconnecting streams to already-running games ([authority.go](../../../front-desk/internal/server/authority.go#L34-L38), [stream.go](../../../front-desk/internal/server/stream.go#L91)).
  - `enroll` reads `state.ServiceID` in a second `a.repo.Read()` after committing; if that read fails, the one-time bearer token is lost permanently ([authority.go](../../../front-desk/internal/server/authority.go#L80-L96)).
  - Relative `turn_secret_file` is not resolved relative to the config file like `state_directory` and `ui_directory` ([main.go](../../../front-desk/cmd/front-desk/main.go#L60-L68)).
  - Both peers wait `PingInterval` (15s) + `PongTimeout` (45s) = **60s** instead of the documented 45s missing-pong deadline ([socket.go](../../../front-desk/internal/server/socket.go#L158-L167), [session.go](../../../node-agent/internal/upstream/session.go#L127-L141)).
  - `node-agent` skips contract-required raster/dimension/SVG validation on cover artwork (`<=10k px/side, <=16M px`), re-downloading and re-uploading invalid 5 MiB covers every 30s ([artwork.go](../../../node-agent/internal/agent/artwork.go#L29-L55), [upstream/artwork.go](../../../node-agent/internal/upstream/artwork.go#L15-L61)).
  - `Docker.Remove` loses `forcedTermination` if `docker rm` fails once after a forced `docker stop` ([docker.go](../../../node-agent/internal/linuxhost/docker.go#L365-L381)).
  - `session.go` `defer` calls `conn.Close` before `cancel()`, stalling dead-socket teardown for up to 5–10s ([session.go](../../../node-agent/internal/upstream/session.go#L22-L31)), and `*protocol.Error` unconditionally pauses reconnects even on transient failures ([session.go](../../../node-agent/internal/upstream/session.go#L266-L270)).
  - `node-agent` `publishStreamers`/`publishArtwork` ignore `c.httpClient` and use case-sensitive `strings.Replace` on `wss://` ([upstream/streamers.go](../../../node-agent/internal/upstream/streamers.go#L18-L26), [upstream/artwork.go](../../../node-agent/internal/upstream/artwork.go#L29-L37)).
- **Security hygiene gaps**:
  - `streamer-agent` does not validate `turn_url` against the contract (`turn://user:pass@IPv4:port`, UDP-only, no STUN/DNS/SSRF) ([game_signaling.rs](../../../streamer-agent/src/game_signaling.rs#L31-L60), [stream_session.rs](../../../streamer-agent/src/stream_session.rs#L341-L346)).
  - `sdp::find_h264_codec` compiles a new `Regex::new` inside a loop over every `a=rtpmap:` match — O(N²) CPU DoS on crafted offers ([sdp.rs](../../../streamer-agent/src/sdp.rs#L26-L49)).
  - `game_registration.rs` reuses the exact same `Sec-WebSocket-Key` across reconnects (RFC 6455 §4.1 violation) ([game_registration.rs](../../../streamer-agent/src/game_registration.rs#L41-L86)).
  - `node-agent` never deletes plaintext 256-bit `StreamerCredentials` from `state.json` after workloads reach `stopped`/`failed`, writes temp `.env` files to `/tmp` instead of mode-`0700` `StateDir`, and loads `catalog_token_file` without mode-`0600` or size checks ([manager.go](../../../node-agent/internal/agent/manager.go#L416-L426), [docker.go](../../../node-agent/internal/linuxhost/docker.go#L302), [main.go](../../../node-agent/cmd/node-agent/main.go#L90-L97)).
  - `front-desk` uses `!=` instead of `equalDigest` in `tokenAuthority` and CSRF checks ([socket.go](../../../front-desk/internal/server/socket.go#L39), [server.go](../../../front-desk/internal/server/server.go#L171)), omits `strings.HasPrefix(..., "Bearer ")` in `uploadArtwork`/`uploadStreamer`, returns `410` before checking the bearer digest in `authorizeStreamer` ([streamers.go](../../../front-desk/internal/server/streamers.go#L89-L105)), exposes `/assets/` directory listing cached `immutable` for 1 year ([ui.go](../../../front-desk/internal/server/ui.go#L21-L25)), and omits `X-Content-Type-Options: nosniff` on API/stream proxy responses.
  - `front-desk/ui`: late 401 from an old login can log out a replacement login in `request()`, `validateStreamEndpoint` allows `Location` to target sibling routes like `.../offer`, `PendingRequests` hides rows immediately while retrying (`!p.sending`) and discards keys on `401`/`429`, `usePoll` triggers fetches when tabs become hidden, `Cover` retries 404s every 10s forever, and `EmbeddedViewer` passes `location.origin` to `useStreamPlayback` (muting audio on localhost front-desk even for remote nodes).
- **Missing NACK/RTX configuration matches the measured loss-correlated freezes**:
  - `SessionMedia::answer()` never sets `do-nack = true` on `webrtcbin`'s video transceiver before `create-answer`, omitting generic NACK/RTX from the SDP answer so sparse RTP packet loss cannot be repaired before the next 60-frame IDR ([stream_session.rs](../../../streamer-agent/src/stream_session.rs#L340-L346), [pipeline.rs](../../../streamer-agent/src/pipeline.rs#L121-L123)). This aligns with the measured delivery fault in [gameplay-hitching.md](../../../streamer-agent/docs/gameplay-hitching.md#L55-L64), while that investigation keeps route-loss location, user decoder path, and applicability to every reported hitch open until validated.
- **Stale documentation**: [docs/configurations/B/README.md](README.md#L3-L4) and [node-protocol.md](node-protocol.md#L509) still state that public streaming, TURN, and embedded playback are unimplemented.

---

## 4. The Ugly — Architectural & Scaling Bottlenecks

### 4.1. The Polling + Full-State JSON Churn Storm (Plausible Contributor to Memory Pressure)

> [!CAUTION]
> [WORK.md](../../../WORK.md#L15) notes that *"A host OOM required a private Go GC budget"*. Four compounding hot loops across the Go services explain why memory and CPU scale poorly even with a handful of active users, making them a strong plausible contributor to host memory pressure (though proving the OOM root cause requires heap profiles and incident logs):

1. **Whole-Database Serialization on Every Tick in `front-desk`** ([store.go](../../../front-desk/internal/sqlstore/store.go#L88-L197)):
   - `Store.Read()` loads and JSON-unmarshals **all 8 tables** under an exclusive `Store.mu`.
   - `Store.Transact()` loads all 8 tables, **JSON-marshals and re-unmarshals the entire database** to deep-copy `before`, runs `reflect.DeepEqual` on every row of every table, and commits a write transaction.
   - This is invoked **5×/sec even when completely idle** (`delivery.pump` write `Transact`), **10×/sec per connected streamer** (`connectStreamer` `Read`), **10×/sec per open viewer SSE** (`streamEvents` `Read`), **4× per single `POST /offer`**, and **1×/sec per running game** because `node-agent`'s `publishStreamers` never marks HTTP `204` grants as done ([upstream/streamers.go](../../../node-agent/internal/upstream/streamers.go#L13-L51)).
2. **10 Hz Idle Full-State JSON Cloning in `node-agent`** ([session.go](../../../node-agent/internal/upstream/session.go#L297), [manager.go](../../../node-agent/internal/agent/manager.go#L151-L156)):
   - `session.go` runs a 100ms ticker calling `c.manager.Observation()` on **every tick** when idle. Each call invokes `clone[T]` (`json.Marshal` + `json.Unmarshal`) **3 times** over all retained users, workloads (including full catalog definitions), and host reports, throwing away 49 out of 50 snapshots immediately.
   - `Reconcile()` compounds this every 2s by calling `m.Snapshot()` (full JSON clone) and then `m.current(prior.ID)` (another JSON clone) for every historical terminal workload ([manager.go](../../../node-agent/internal/agent/manager.go#L287-L322)).
3. **4–5× JSON Parse/Marshal per Frame in `control-protocol` & `socket.go`** ([codec.go](../../../control-protocol/codec.go#L17-L135), [types.go](../../../control-protocol/types.go#L279-L302), [socket.go](../../../front-desk/internal/server/socket.go#L226-L231)):
   - `protocol.Decode` parses every frame 4 times while building fresh reflection field maps per struct; `protocol.Encode` marshals and then calls `Decode`; `Update.MarshalJSON` marshals → unmarshals to map → re-marshals; `socket.go`'s `connectionID()` re-marshals and unmarshals every incoming frame (up to 256 KiB) solely to read `Header.ConnectionID`; and every 5s `Update` deep-copies `domain.Observation` via JSON round-trip inside the SQLite write transaction (`socket.go:302-304`).
4. **Unbounded Monotonic Growth + O(N) Reconnect Lookup Storm (Intentional v1 Baseline)**:
   - [node-protocol.md](node-protocol.md#L379-L382) and [WORK.md](../../../WORK.md#L19) intentionally defer automatic pruning in v1 to preserve workload-ID reuse protection and command history (only expired sessions lack background cleanup, pruning only on login). Combined with whole-state reloads, however, every launch permanently slows down every 100ms/200ms tick, and on every `node-agent` reconnect `delivery.go` sequentially looks up **every historical command ever sent** 32 at a time before allowing any new Play/Stop ([delivery.go](../../../front-desk/internal/server/delivery.go#L153-L193)). Bounding retention requires an explicit protocol/contract decision before sustained production use.

### 4.2. Storage & Frontend Boundary Leaks

- **`domain.Repository` blocks the planned PostgreSQL adapter**: [domain/types.go](../../../front-desk/internal/domain/types.go#L94-L99) exposes whole-world `Read() State` and `Transact(func(*State))`. A hosted PostgreSQL adapter cannot feasibly implement that interface without serializing the entire database into memory on every HTTP request. Also, `sqlstore/store.go` sets `PRAGMA foreign_keys=ON` / `busy_timeout` via `db.Exec` once instead of in the DSN, and `syncRecords`'s `ON CONFLICT DO UPDATE` only updates `data` (never indexed columns).
- **Frontend private cross-app imports**: [front-desk/ui/README.md](../../../front-desk/ui/README.md#L16-L17) promises not to import the standalone viewer's private hooks, yet [EmbeddedViewer.tsx](../../../front-desk/ui/src/EmbeddedViewer.tsx#L4-L13) imports `../../../web-stream-client/ui/src/...` via Vite's `@` alias—dragging in broken Tailwind classes, standalone `localStorage` settings, and `isLocalAgent` assumptions while still duplicating `ViewerScreen` (minus pointer-lock HUD, stats, and collapsible mobile toolbar).
- **Zero structured logging in `front-desk` and sparse disconnect logging in `streamer-agent`**: `front-desk` has no `log/slog` anywhere — persistence 503s, protocol disconnects, snapshot faults, and forced viewer revocations fail silently. Plus `markFault` can freeze an entire deployment with no operator CLI/HTTP recovery mechanism ([delivery.go](../../../front-desk/internal/server/delivery.go#L13-L23)).
- **God structs / god functions**:
  - `front-desk`'s `App` mixes auth, rate-limiting, authority WSS, streamer registry, viewer registry, and TURN under one mutex.
  - `node-agent`'s `upstream.Client.session` (330 lines, 15+ locals, stringly-typed `phase`), `linuxhost.Docker.CreateWithRegistration` (115 lines), and `operator.tuiModel` (30 flat fields across 5 files).
  - `streamer-agent`'s `stream_session.rs` (1,313 lines) and `game_signaling.rs` scraping Axum `Response`/`Location` headers instead of sharing a typed signaling service with `http.rs`.

---

## 5. How to Improve — Prioritized Roadmap

### P0: Immediate Production & Security Blockers (Small, Surgical Fixes)

1. **Fix `front-desk` `WriteTimeout` for SSE & offers** ([main.go](../../../front-desk/cmd/front-desk/main.go#L98), [stream.go](../../../front-desk/internal/server/stream.go#L384-L421)):
   - Remove global `WriteTimeout: 15s` (or clear/extend deadlines with `http.NewResponseController(w).SetWriteDeadline(...)` on `/stream/events` and `/stream/offer`), check `fmt.Fprint`/`Fprintf` write errors in `streamEvents`, close an `app.shutdown` channel in `App.Close()`, and add a test using real `http.Server` timeouts.
2. **Eliminate cross-container HTTP signaling exposure** ([docker.go](../../../node-agent/internal/linuxhost/docker.go#L269-L286)):
   - When `registration.Token != ""` (Configuration B), set `CONTAINERZ_AGENT_BIND_ADDRESS=127.0.0.1` and omit `--publish 127.0.0.1::8080/tcp` (preserving `docker exec curl 127.0.0.1:8080/offer` readiness checks while blocking both bridge-network and host-local unauthenticated HTTP signaling). Ideally also place game containers on a dedicated Docker bridge network with `enable_icc=false`.
3. **Fix reverse-proxy login rate-limiting & systemd privilege** ([accounts.go](../../../front-desk/internal/server/accounts.go#L53-L86), [front-desk.service](../../../front-desk/deploy/front-desk.service)):
   - Support explicit `trusted_proxy_ips` (reading `X-Forwarded-For` only from trusted proxies) or delegate per-IP throttling to Caddy while keeping per-username + Argon2 concurrency throttling in Go; charge failures only on actual credential mismatch.
   - Add a dedicated unprivileged `User=` / `Group=` and full systemd sandboxing (`CapabilityBoundingSet=`, `PrivateDevices=true`, `ProtectKernel*`, `RestrictAddressFamilies=`, `SystemCallFilter=@system-service`) to `front-desk.service`.
4. **Fix `WireCheck` sentinel preservation & mid-resync command handling (`node-agent`)**:
   - Whitelist `protocol.InventoryOwnershipConflictReason` in `WireCheck` ([protocol.go](../../../node-agent/internal/agent/protocol.go#L207-L209)).
   - In `session.go:241`, reject `CommandMessage` only when `!synchronized`, not during mid-connection catalog resyncs; cancel `ctx` before `conn.Close` in `defer`.
5. **Fix `front-desk` Stop loop, streamer error handling, and security nits**:
   - Add backoff before minting replacement `Stop` commands after rejection ([delivery.go](../../../front-desk/internal/server/delivery.go#L234-L274)); set `l.lookedUp[id] = true` when `*protocol.Result` arrives; handle transient `a.repo.Read` errors in `connectStreamer` separately from `authorizeStreamer` failures (skipping `reconcileViewers` and tolerating brief read errors with bounded retries instead of immediately returning and tearing down the streamer socket and its viewers); do not `snapshot.ack` a failed `validateObservation`; skip `recoveryFault`/`rejected` in `reconcileIntents`; capture `serviceID` inside `enroll`'s transaction; resolve relative `turn_secret_file` in `main.go`; require `"Bearer "` prefix and `equalDigest` everywhere; check bearer digest before `410`; disable `/assets/` directory listing and add global `X-Content-Type-Options: nosniff`.
6. **Harden `streamer-agent` inputs**:
   - Validate `turn_url` (`turn://` + percent-encoded userinfo + IPv4 literal + port, no query/TCP/STUN) and rewrite `sdp::find_h264_codec` as a linear single-pass line parser.

### P1: High-Impact Performance, Reliability & UX Fixes

1. **Stop the GC/CPU churn across `node-agent`, `front-desk`, and `control-protocol`**:
   - **`node-agent`**: Guard `c.manager.Observation()` in `session.go:297` behind `if phase != "ready" || dirty || time.Since(lastPublication) >= c.publishInterval`; replace JSON `clone[T]` with typed copy helpers; skip `prior.Terminal()` before `m.current()` in `Reconcile`; track HTTP `204` in `publishStreamers` (and reuse `c.httpClient` + connection token + `url.Parse`); validate artwork dimensions/format locally and cache permanent failures; deduplicate `nvidia-smi` calls in `HostMonitor.Sample` and add a timeout in `Docker.gpu`.
   - **`front-desk`**: Stop holding `App.mu` across `l.write(...)` and `websocket.Accept(...)`; split `App.ready` into `observationFresh` (for streaming/staleness) vs. `launchReady` (adds catalog); replace 100ms/200ms SQLite polling loops with an in-process change-notification channel + slow fallback timer; cache/normalize `Observation` and avoid `connectionID()` JSON round-trips.
   - **`control-protocol`**: Cache struct reflection metadata (`sync.Map` per `reflect.Type`), eliminate redundant JSON re-parses in `Decode`/`Encode`, and replace `Update.MarshalJSON`'s map round-trip with a typed shadow struct.
2. **Decouple `node-agent` inventory polling from slow Docker mutations**:
   - Run container `Create`/`Start`/`Remove` asynchronously per workload (at most one active worker per `workloadId`) so `Reconcile` keeps refreshing `Inventory()` every 2s without false staleness during 15s container stops. Delete `StreamerCredentials[id]` on terminal state, move temp `.env` files into `StateDir`, and enforce `0600` checks on `catalog_token_file`.
3. **Fix `streamer-agent` cancellation, lock scopes & startup latency**:
   - Thread a cancellation `AtomicBool`/`watch` into `StreamSession::start()` so WS disconnect immediately aborts setup; drop `self.video` before `sync_state_with_parent`/`recv_timeout` in `replace_video` and clear `retired_video`; flush `pipeline.bus()` before `media.write()` in `StreamSession::stop()`; drop `self.state` before `session.stop()` in `start_scoped` and before `info_of()` in `info()`; replace `.unwrap()` lock calls with a poison-recovering helper; rebuild WS `Request` per dial for fresh `Sec-WebSocket-Key`; treat transient HW-encoder `NoData` as `NotReady` instead of silently falling back to CPU `x264`; wait on the bus in `probe_first_buffer_status()`.
   - When ready to address gameplay hitching: set `do-nack = true` on the video transceiver before `create-answer` and validate under controlled sparse RTP loss.
4. **Fix `front-desk/ui` & `web-stream-client` bugs**:
   - Fix `observeSession.read()` abort crash (`session-lifecycle.ts:69`) and add a timeout to `PATCH`.
   - In `EmbeddedViewer.tsx`, guard `disconnect()` on active `state.status` so ended reasons aren't clobbered to `"idle"`, fix `streamRequest` JSON error parsing and `postOffer` error swallowing, check session status briefly before failing on ICE `failed`/`closed`, pass an explicit `startMuted` option instead of `location.origin`, and add a bounded ICE connect timeout + friendly status labels.
   - Remove the stale *"Browser playback isn't available yet"* notice in `Player.tsx:451-453`, extract `RotateCredentialModal` with its own `useTask()`, fix `PendingRequests` flicker and `401`/`429` deletion, guard `request()` 401s by captured `csrf`, guard `usePoll` `visibilitychange` with `!document.hidden`, and cap `Cover` retries.

### P2: Structural Refactors (For Long-Term Maintainability & Configuration C)

1. **Replace whole-world `domain.Repository` with targeted indexed methods**:
   - Move from `Read() State` / `Transact(*State)` to focused queries (`SessionByHash`, `AccountByUsername`, `UpsertWorkload`, `PendingCommands`, `PutStreamerGrant`, etc.) with normalized tables, SQLite DSN `_pragma=` parameters, incremental migrations, and a contract-approved retention/archival policy (reconciling [node-protocol.md](node-protocol.md#L379-L382)'s v1 no-pruning baseline with snapshot bounds and reconnect `lookup` scope). This makes the future hosted PostgreSQL adapter realistic and eliminates O(N) memory scaling.
2. **Decompose god structs/files & add structured observability**:
   - Split `front-desk` `App` into `AuthService`, `AuthorityHub`, and `StreamHub` with narrow locks, add `log/slog` structured operational logging, and add an explicit operator recovery workflow for `recoveryFault`.
   - Split `node-agent/internal/upstream/session.go` into a `sessionState` type with an enum `phase`, split `streamer-agent/src/stream_session.rs` into submodules (`mod.rs`, `media.rs`, `video_update.rs`, `monitor.rs`), and extract a typed signaling service shared by `http.rs` and `game_signaling.rs` (eliminating Axum response scraping).
3. **Properly package shared viewer UI**:
   - Either promote the shared viewer hooks & Cirrus-styled controls (`InputMenu`, `StreamSettingsPicker`, fullscreen/pointer-lock/audio handling, using `@kumori/ui` CSS instead of Tailwind) into a real workspace package consumed by both `web-stream-client/ui` and `front-desk/ui`, or build `EmbeddedViewer` directly on `@kumori/web-stream-client` + `@kumori/ui` without private cross-app imports. Enable `noUnusedLocals`/`noUnusedParameters`/`oxlint` and `<StrictMode>` + `<TooltipProvider>` in `front-desk/ui`.
