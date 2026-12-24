# Configuration B lifecycle contract

Status: Configuration B is complete—node-agent outbound control, front-desk management UI,
authenticated browser signaling, TURN configuration, embedded playback, and external-browser
public acceptance have all passed.
See the [topology](../SUMMARY.md#b-front-desk--single-node) and
[project status](../../../STATUS.json).
The [execution authority protocol](node-protocol.md) defines the shared WSS messages,
enrollment, observations, command results and recovery behavior.

Use the [front-desk guide](../../../front-desk/README.md) for the backend and the
[node-agent guide](../../../node-agent/README.md) for local operation.
The CLI and TUI supply user/workload identity locally and use direct loopback
streaming through the existing configuration A viewer. The front-desk ownership,
authentication and TURN-only behavior below describe the full B target.

This contract covers one native Linux Docker node serving multiple authenticated
users through a public front desk. Node management and container signaling use
separate outbound WSS connections. WebRTC video, audio and input use TURN only.
Managed placement, cross-node storage, and optional telemetry collection are
outside the first implementation. Current node health and resource reporting
are required as described below. [Single-node lobby networking is opt-in](../../../node-agent/README.md#enable-configuration-b-lobbies).

## Ownership and identity

| Owner                  | Responsibility                                                                                                                                                                                    |
| ---------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `front-desk`           | Authenticate users, authorize catalog access and workload actions, persist launch intent, route commands and stream signaling, issue temporary TURN credentials, and expose owner-filtered state. |
| `node-agent`           | Report host health and resources, check launch prerequisites, persist workload execution state, manage Docker and local player volumes, and reconcile containers.                                 |
| `container-repository` | Supply published software definitions and read-only installation mounts through the existing [catalog contract](../../../container-repository/server/README.md).                                  |
| `streamer-agent`       | Register the container's signaling connection and own WebRTC sessions, capture and input cleanup through the existing [streaming contract](../../../streamer-agent/docs/game-signaling.md).       |

Use separate identities for separate lifetimes:

- `userId`: the account's stable deployment player-storage identity. An operator
  can adopt an existing local ID at account creation to preserve saves. Display
  names and game-specific usernames never identify storage.
- `authorityId`: the one enrolled execution backend identity, authenticated
  independently of accounts. B uses the standalone node as that authority.
- `workloadId`: front-desk-generated identity for one launch attempt, bound to its
  user, software and selected version in the deployment. A retry after a terminal attempt gets
  a new ID; reconnecting services retain the current ID.
- `commandId`: identifies a launch or stop operation across delivery retries. An
  acknowledgement means accepted or rejected, not that Docker has finished.
- `sessionId`: streamer-assigned identity for one viewer connection. Reopening a
  viewer creates another session without creating another workload.

The front desk derives ownership from authentication; clients cannot select an
arbitrary user, mount, image, Docker option or agent endpoint. Commands carry
validated launch intent, and the node applies its configured launch settings.
Node credentials and per-workload signaling credentials never appear in player
responses, snapshots or logs. Preserve the existing `GAME_STREAM_*` registration
interface while its launch coordination migrates.

## Node health and resource reporting

The node reports current health and resources to the front desk over its
outbound management WSS connection. Send a full report after reconciliation,
periodic updates while connected, and updates when readiness or workload
state changes. Include observation times so the front desk can distinguish
current measurements from stale reports. Heartbeats detect connection loss;
they do not prove Docker, storage or graphics are ready.

Reports include:

- Health of Docker access, container inventory, required software mounts, local
  player storage and GPU/runtime readiness, with actionable reasons for failures.
- Host CPU capacity and sampled utilization, total/available RAM, and capacity/free
  space for player storage and Docker's data filesystem.
- Detected GPUs and supported runtime/encoding capabilities. Include graphics
  memory and utilization where the vendor/platform exposes them reliably.
- Active workloads, their lifecycle states, and launch readiness with reasons for
  any prerequisite failures.

Unsupported or failed measurements are explicitly unavailable, never zero.
Missing usage counters alone do not block launches. Initial resource measurements
are informational; automatic capacity admission, reservations, CPU/RAM limits,
swap policy, GPU allocation/sharing policy and storage quotas are deferred for a
separate design. Retain checks for usable mounts, images and the configured GPU
runtime, plus the user/software exclusion needed to protect player files.

The front desk exposes detailed reports only to authorized operators; players get
their own workload status and safe availability/error messages. Stale reports
cannot establish launch readiness. The node still checks actual prerequisites
when admitting each command. Collection belongs to node-agent's host/platform
adapters; reporting and lifecycle rules remain independent of GPU vendor.

These reports support normal operation without a telemetry server. Prometheus
export, Grafana dashboards, historical metrics and detailed per-stream telemetry
remain optional follow-up work.

## Admission and persistent data

The node enforces at most one nonterminal workload per `(userId, software_id)`,
including attempts that are preparing, starting, stopping or awaiting cleanup. Different
users and different software may run concurrently; initial operation relies on
the operator to avoid overcommitting the host. Two versions of the same software cannot run against the same player's files at once.

Standalone player data uses a named local Docker volume keyed by stable user and
software identity, independent of workload ID and software version. Stop, failure,
container removal and service restart preserve it. Changing versions reuses that
data and does not guarantee save compatibility; backups, migrations and deletion
need separate explicit operations. Each container receives only its owner's
player volume. Use the definition's player mount and UID/GID requirements.

Each accepted launch records the selected catalog definition and effective launch
profile so later catalog edits do not change the running attempt. Resolve the
runtime image to a concrete local image identity before container creation. Use
the definition's read-only software mount and writable player mount with
`volume-nocopy`. The repository's `player_storage_owner` field does not
instruct standalone nodes to contact a plexus; mode determines player storage.

Check installation access, usable local player storage, image availability and
the configured GPU/runtime before starting the game. Catalog resource estimates
are advisory; zero means unmeasured. Require an authenticated live manifest check
for every new launch, then reuse the exact cached image or prepare it on demand.
The [registry operator guide](../../../container-repository/docs/registry.md) defines immutable image references and provisioning. Reject launches when inventory or
required prerequisites cannot be verified. Hold the user/software exclusion
until cleanup is confirmed.

## Workload states

| State       | Meaning and allowed next states                                                                                                                                                            |
| ----------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `preparing` | Launch intent is persisted while the selected runtime is downloaded. Moves to `starting` when ready or `stopping` on cancellation, failure or timeout.                                     |
| `starting`  | Launch intent is persisted and admission/startup is in progress. Moves to `running` or `stopping`.                                                                                         |
| `running`   | The game container is live and local agent readiness has passed. Moves to `stopping` on explicit stop, process exit or fatal workload failure. Stream availability is reported separately. |
| `stopping`  | Startup is cancelled or container termination/removal is in progress. Moves to `stopped` or `failed` only after cleanup is confirmed.                                                      |
| `stopped`   | Terminal: explicit stop or normal game exit, with no owned game container or active stream remaining. Player data is retained.                                                             |
| `failed`    | Terminal: startup or execution failed and cleanup is confirmed. Includes a stable reason and safe diagnostic message. Player data is retained.                                             |

Admission rejection creates no container and returns an actionable error. Once a
launch is accepted, its attempt remains queryable through a terminal outcome.
Startup cancellation and early exits may pass through `stopping` immediately.
An exit before readiness is a startup failure; after readiness, a successful game
exit is `stopped`, while a crash is `failed`. An accepted user stop reports
`stopped` even if termination needs escalation; record that escalation separately.

Report node connectivity and stream availability independently of these states.
An offline node makes its last workload observation stale; it does not prove a
game stopped or free its resources. Unknown Docker state must never be reported
as an empty node. Cleanup errors keep the attempt in `stopping` with an actionable
diagnostic and retry; they do not permit another writer to its player volume.

## Launch, attach and stop

1. The front desk authenticates and authorizes Play, resolves the selected active
   catalog version, and persists the workload and launch command before sending it.
   Reject new launches while the node is offline or awaiting reconciliation.
2. The node durably records acceptance before side effects, locks the
   user/software slot, prepares mounts and starts a labeled container.
   Labels identify the owning node, workload, user, software and version; secrets
   stay out of labels. Readiness has a bounded, configurable deadline that allows
   first-run setup. A timeout cancels startup and cleans up the attempted launch.
3. The container's streamer registers directly with the front desk using a
   credential scoped to this workload. The front desk binds registration to the
   expected attempt; it cannot authorize a different user or container. `running`
   alone does not enable the viewer: the node must be current and the matching
   streamer connected before attachment is offered.
4. The front desk authorizes each viewer operation against workload ownership,
   issues short-lived TURN credentials, and forwards signaling using the existing
   agent protocol. Both browser and agent enforce relay-only WebRTC. One viewer
   controls a workload at a time; a newly authorized attachment may replace its
   previous stream. It must never replace another user's workload.
5. Stop targets the workload ID, cancels pending startup, prevents new attachments
   and asks the node to terminate the container. Stop the stream promptly when
   signaling is available. Give the container a bounded graceful shutdown period,
   then force termination if necessary. Confirm container removal, revoke its
   signaling authorization, and release the user/software lock. Keep the
   terminal result and player data.

Container stop cannot guarantee an in-game save. Users must save before stopping.
Closing the viewer, losing WebRTC, logging out or receiving `sessionEnded` ends
the viewer's control, while the game remains running until explicit stop or exit.
Stream `stop` and workload Stop are different operations. Consume unsolicited
session-end events and retained status as defined by the streaming contract;
never infer container exit from a stream reason such as `captureFailed`.

## Retries, ordering and reconciliation

Delivery is at least once. Repeating a command ID with the same payload returns
its existing result; reusing it with a different payload is rejected. Repeated
Play for an occupied user/software slot returns the current workload instead of
creating another container. Failed or stopped attempts require an explicit new
Play. A delayed launch for an already cancelled or terminal workload cannot
resurrect it, and a delayed Stop for an older workload cannot stop its replacement.
Repeated Stop for a known terminal workload succeeds without touching player data.

Persist accepted intent and its outcome sufficiently to reject old retries after
restart. Retention must cover the command retry window; a retry referring to an
expired or unknown workload cannot silently create a replacement attempt. New
launch commands need a bounded validity window so expired deliveries are rejected
even after their deduplication records expire. A replacement node connection fences
the previous connection. State snapshots carry an ordering revision scoped to the
current connection; the front desk discards superseded observations.

The node reconciles its durable records against its labeled Docker inventory on
startup and reconnect, then sends a full snapshot before it accepts fresh launches.
Recover matching live containers without creating replacements. Inspect exited
containers and finish pending cleanup. Missing containers produce a failed outcome
unless completion was already recorded. Conflicting or unrecognized owned
containers block affected launches for operator resolution; leave unrelated
containers untouched. If Docker inspection fails, report unavailable state and
retry rather than inventing successful cleanup.

Losing node WSS preserves games and saves. The node retries with bounded backoff;
the front desk marks observations stale, blocks new launches/attachments, and may
persist an authorized Stop for delivery after reconciliation. Show Stop as pending
until the node confirms it. Front-desk and node process restarts reconcile existing
workloads; they never automatically relaunch a game or manufacture a terminal state.

Losing streamer WSS ends the associated stream and makes attachment unavailable,
while the workload may continue. Target B behavior is authenticated streamer
reconnection to the same live workload, followed by a fresh viewer session. Only
one signaling connection may own a workload at a time; superseded connections
cannot affect its new sessions. Terminal workloads reject registration and retries.
Streamer reconnect and generation-scoped viewer cleanup are implemented as defined
in the [streaming contract](../../../streamer-agent/docs/game-signaling.md). Embedded
playback and real public TURN acceptance remain pending.

## Acceptance boundary

The first node milestone launches catalog-backed OpenArena, stops/removes its
container while retaining settings, and recovers a live workload after node-agent
restart. Exercise duplicate launch, Stop during startup, readiness failure,
container exit/crash, Docker unavailability and interrupted cleanup. Verify health
and resource reports, stale/unavailable measurements, and prerequisite failures. Verify that stale commands cannot affect a replacement workload.

Full B acceptance adds authenticated library/launch/viewer integration, temporary
TURN credentials and a verified relay-only connection from outside the host LAN.
Exercise two users' data and authorization isolation, prerequisite rejection, version
exclusion, viewer replacement, pending offline Stop, and front-desk/node/streamer
reconnection. Verify save/settings persistence across container recreation and
that stream failure leaves workload state accurate. Launch and shutdown deadlines,
heartbeat expiry, credential lifetime and retry/record retention limits must be
documented configuration and covered by failure-path checks before acceptance.
