# Node management protocol v1

Status: shared types and durable node admission implemented; WSS transport is pending.
The [lifecycle contract](README.md) defines workload behavior. This document owns
its shared node/front-desk wire contract; [WORK.md](../../../WORK.md#configuration-b)
tracks delivery.

## Purpose and ownership

A standalone `node-agent` opens one outbound connection to `front-desk`. It receives
Play/Stop commands and reports workloads, local user profiles, catalog metadata
and current health/resources. The front desk persists authorized intent; the node
persists acceptance and reports what actually happened. An accepted command is not
proof that a game is running or stopped.

Local CLI/TUI control remains available through the same lifecycle manager and
command history. Locally started games appear in remote observations too. A
front desk may associate them with an account only through its explicit user-ID
binding; it must not create replacement launches when importing observations.

This protocol carries no browser signaling, SDP, TURN secrets or media. Streamers
keep their separate [signaling connection](../../../streamer-agent/docs/game-signaling.md).
Resource management, remote user-profile editing, artwork transfer and managed
configuration C are outside v1. Managed nodes must not bypass their node-plexus.

## Reuse and policy boundaries

Different front-desk products use the same management contract. Free-play and
paid/tiered offerings own account authentication, game access and product policy
at the front desk. It authorizes requests and resolves concrete launch settings;
node-agent and node-plexus do not interpret payment status or tier names. Catalog
defaults and node prerequisite checks still apply. A front desk that requires
specific display settings resolves the optional fields explicitly before Play.
Billing and enforced streaming entitlements remain deferred; launch display
settings do not establish stream-quality limits.

Each deployment has one front-desk authority. In configuration B the standalone
node connects directly to that front desk. In [configuration C](../C/Design.md),
managed nodes connect exclusively to node-plexus, and the plexus connects upstream
to the chosen front desk. Product variants do not require simultaneous connections
to multiple front desks or alternative node launchers.

Reuse the workload lifecycle, Play/Stop concepts, display types, durable outcomes,
deduplication, lookup barriers, connection fencing and snapshot/report mechanisms
on node-to-plexus connections. Connection IDs, observation sequences and command
history are scoped to their respective peers; the plexus terminates each hop and
persists the mapping from upstream intent to selected node, command and actual
workload. It resolves uncertain acceptance before considering another placement.
Node-local deduplication alone cannot enforce cluster-wide user/software exclusion.

The plexus owns placement, cluster-wide exclusion, shared player-storage identity
and allocation, lobby networking and aggregated observations. Preserve each node's
catalog revision when validating its selected launch. Managed controller identity,
handshake, storage/network assignments and the plexus/front-desk contract need
explicit future design. Current v1's `mode: "standalone"`, `frontDeskId` and local
player-volume ownership remain unchanged; reuse does not enable configuration C.

## Connection and enrollment

- Endpoint: `GET /api/v1/nodes/connect`, upgraded to WebSocket with subprotocol
  `kumori.node.v1`. Use WSS with normal certificate/hostname verification. Plain WS
  is permitted only to literal loopback addresses for development tests.
- Initial enrollment is operator provisioning: the front desk creates an enabled
  node record and a unique random 256-bit bearer token. The operator installs the
  node ID, expected front-desk ID, connection URL and credential-file path on the
  node. There is no automatic discovery or public enrollment endpoint in v1.
- The node sends `Authorization: Bearer TOKEN`. The token identifies exactly one
  node; the front desk stores its digest, and the node reads the secret from a
  private file. Never reuse repository or streamer credentials. Tokens, URLs with
  credentials and raw Authorization headers must not enter snapshots or logs.
- Return HTTP 401 for missing/invalid credentials, 403 for a disabled node, and
  426 when the required subprotocol is unavailable. Failed authentication never
  replaces an existing valid connection. Revocation also closes the active socket.
- Credential rotation is operator-driven. Authentication, protocol or identity
  rejection pauses remote reconnect attempts until configuration/credentials are
  corrected and the daemon restarted. Local control and existing games continue.

The first node message is `hello`; the front desk replies `welcome`:

```json
{
  "type": "hello",
  "nodeId": "gaming-host",
  "stateId": "7c04ca45bd6548b1b69f6edb78e15634",
  "bootId": "23148ba85bc744dc96cb9dfcb6df60eb2",
  "agentVersion": "0.1.0-dev",
  "mode": "standalone"
}
```

```json
{
  "type": "welcome",
  "frontDeskId": "b4ba38e62bbf40e7b886b089c683e42a7",
  "connectionId": "824994d4c53a49cd96dbc9de7527f046"
}
```

`nodeId` must match the authenticated record. `stateId` is generated once and
persisted with node state, including when upgrading existing state. `bootId` is
new for each daemon process. The front desk binds the first approved `stateId` to
its node record; a changed value requires operator recovery/re-enrollment, not
silent acceptance of an apparently empty node. A restored older backup can keep
its state ID, so contradictory command history still requires recovery below.
`frontDeskId` is a stable, persisted service identity and must match node configuration.

Every subsequent JSON message carries the current `connectionId`. A valid new
connection fences the old one, which closes with code 4001. Both peers discard
messages from superseded sockets. The node checks the active connection again in
the same critical section that commits command acceptance. Already accepted work
continues; queued old-socket commands cannot become new mutations after fencing.
A changed state ID or failed hello must not displace a valid bound connection.

## Synchronization and readiness

1. Authenticate, exchange hello/welcome, and activate the connection fence.
2. The node reconciles Docker with durable records and sends a coherent full
   snapshot. If inspection fails, it sends retained records with unavailable
   inventory rather than claiming there are no games.
3. The front desk validates and durably records the complete snapshot, then sends
   `snapshot.ack`. Partial snapshots never replace its previous observation.
4. The node flushes changes made during synchronization and sends a fresh readiness
   update. Only then may the front desk dispatch new launches, and only while
   inventory is ready, catalog metadata is current and account ownership is known.
5. Both sides resolve previously uncertain commands before admitting a conflicting
   launch. Known pending Stops have priority over retrying Play.

A new connection starts with observation sequence 1. The sequence increases for
each complete snapshot or `update` written on that connection; it never resets
until the connection ID changes. Results and lookup replies do not advance it.
The front desk ignores older sequences. It requests `resync` on an inconsistent
update, retains its previous data as stale, and blocks Play until synchronization
finishes again. A resync snapshot uses the next sequence, not a new connection ID.

### Full snapshots

A snapshot consists of `snapshot.begin`, zero or more `snapshot.page` messages,
and `snapshot.end`, all sharing `connectionId`, `snapshotId` and `sequence`.
The begin message contains `observedAt`, `inventory`, `report`, `catalogStatus`
and counts for `users`, `workloads` and `catalog`. Pages identify one collection
and a zero-based `offset`, with an `items` array. End repeats the snapshot identity.

Send collections in users/workloads/catalog order, with contiguous offsets and
unique IDs within each collection. Counts must match at end, including empty
collections. Freeze the logical snapshot before paging; do not mix revisions.
The receiver applies it atomically and replies:

```json
{
  "type": "snapshot.ack",
  "connectionId": "824994d4c53a49cd96dbc9de7527f046",
  "snapshotId": "4b4af03d0b0c4b679c9ef00f3f02e75c",
  "sequence": 1
}
```

Only one snapshot may be in flight. State updates wait for its acknowledgement;
command results, lookup replies and WebSocket heartbeats may interleave. A failed
or interrupted snapshot is discarded and the next connection starts a full sync.

### Updates

An `update` has `sequence` and `observedAt`, and at least one of `users`,
`workloads`, `inventory`, `report` or `catalogStatus`. User and workload arrays
contain complete upserts, not field patches. No records are removed in v1.
Omitted components retain their previous observation. Catalog entries change only
through another full snapshot, so its revision and entries become visible together.

Publish workload/profile changes promptly; the existing reconciliation interval
bounds detection of Docker changes. Publish inventory and cached health at least
every five seconds, including unchanged readiness. Sample resources independently
of clients using the node's configured sampler. Preserve original sample timestamps;
re-sending a cached report must not pretend it was freshly measured. Coalesce pending
upserts by ID and health to its latest value before assigning an outgoing sequence.

The front desk uses its own receipt clock for connection/report freshness and
marks readiness stale after 15 seconds without an inventory update, even if ping/pong
still works. Old resource samples are marked stale separately; unavailable counters
remain unavailable. The node also rechecks current prerequisites when accepting Play.
On disconnect, keep the last observation with an offline/stale marker. Never clear
it into an empty node or infer that its containers stopped.

## Report contents

The wire projection is deliberately smaller than the local `/v1/status` response.
Do not serialize that entire response as the network contract.

| Collection/component | Required contents                                                                                                                                                                                                                                                                        |
| -------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `users`              | `userId`, `displayName`, `archived`, `createdAt`, `updatedAt`, using the local profile semantics.                                                                                                                                                                                        |
| `workloads`          | `workloadId`, `userId`, `softwareId`, `softwareVersion`, lifecycle `state`, effective `display`, `createdAt`, `updatedAt`; optional `reason`, sanitized `diagnostic`, `imageId`, `forcedTermination`. Include every retained workload, including terminal and locally started workloads. |
| `catalog`            | `softwareId`, `softwareVersion`, `softwareName`, `description`, `softwarePlatform`, `executionEnvironment`, and `launchDefaults` (`width`, `height`, `fps`). These are the active published versions available through the node's configured repository.                                 |
| `inventory`          | `ready` and optional `reason`, with the same fail-closed meaning as local inventory readiness.                                                                                                                                                                                           |
| `report`             | The existing [node report](../../../node-agent/internal/agent/types.go) fields: sampling interval/time, CPU/RAM, Docker/player filesystem capacity, GPUs and readiness checks. Metric units and null/error semantics stay unchanged. Use null until the first sample.                    |
| `catalogStatus`      | `available`, opaque `revision`, `observedAt` for the last successful fetch, and optional sanitized `reason`. Initial unavailable catalogs have no revision and an empty collection.                                                                                                      |

Exclude loopback agent URLs, container IDs, full software definitions, runtime
arguments/environment, installation/player mount paths and credentials. Sanitize
errors at the transport boundary. Detailed reports and unmapped profiles are for
operators; player responses are filtered by the authenticated account binding.

The node supplies catalog metadata because the front desk cannot assume direct
access to the LAN repository. Refresh it every 30 seconds and before accepting a
new Play. A revision changes whenever validated launch definitions, active versions
or software storage change, and remains stable across restart for identical data.
Use a node-computed content digest; front desk treats it as opaque and only echoes
it. A failed refresh marks the catalog unavailable while retaining its last known
entries/revision as stale. After 90 seconds without a successful fetch it is also
unavailable. Catalog publication does not prove a runtime image, mount or GPU is ready.

A successful refreshed catalog is published with a full snapshot when its revision
changes; an unchanged revision needs only a `catalogStatus` update. Required-version
and revision checks use the same validated fetch that supplies the accepted workload
snapshot. Do not check against one fetch and then launch a different definition.

## Play and Stop

Front desk persists authorized intent and the outgoing command before sending it.
A command message wraps the existing command concepts:

```json
{
  "type": "command",
  "connectionId": "824994d4c53a49cd96dbc9de7527f046",
  "operation": "play",
  "command": {
    "commandId": "13d5b794b72747b28d48fa038e785e66b",
    "workloadId": "254bedcfb3e547a28b2dc802bbf012ed6",
    "userId": "alice",
    "softwareId": "openarena",
    "softwareVersion": "0.8.8",
    "catalogRevision": "node-issued-catalog-revision",
    "display": { "fps": 45 },
    "expiresAt": "2026-12-14T09:05:00Z"
  }
}
```

Identifiers and times above are illustrative. Play requires all command fields
except `display`. Display width/height/FPS are independent optional overrides;
[validation and default resolution](../../../node-agent/README.md#game-display-settings)
are unchanged. Required software version and catalog revision prevent launching a
selection that changed after the player saw it. The node still selects the image,
mounts and runtime itself; front desk cannot supply Docker options or file paths.

Stop uses `operation: "stop"` and only `commandId`, `workloadId`, `expiresAt` in
its command. It targets the exact workload, never a user/game wildcard. Front desk
authorizes the target using observed ownership; node credentials authenticate the
controller, not the browser user. A known terminal workload accepts Stop as a no-op.
An unknown workload is rejected; it is not a terminal-state observation.

All new command/workload IDs use at least 128 random bits and fit the existing
1–80 character identifier rules. A retry retains the original ID and semantic
payload. `connectionId` is delivery metadata. `expiresAt` is also excluded from
semantic comparison to preserve local deduplication behavior, but front desk must
never extend the lifetime of an already dispatched Play.

### Requested display changes

V1 display overrides apply at launch; another Play for an occupied user/software
slot returns the existing workload without changing its settings. Runtime display
changes remain deferred. The tentative direction for games requiring a restart
is an explicitly requested container replacement: Stop the exact workload, wait
for confirmed cleanup, then Play with new command/workload IDs and the same player
identity/storage. Define save warnings and cancellation/recovery behavior before
implementing this flow. This adds no restart command or automatic restart after
failure, and does not introduce streaming-entitlement enforcement.

### Results and command history

The node persists an accepted command and its lifecycle intent before emitting:

```json
{
  "type": "result",
  "connectionId": "824994d4c53a49cd96dbc9de7527f046",
  "commandId": "13d5b794b72747b28d48fa038e785e66b",
  "operation": "play",
  "outcome": "accepted",
  "workloadId": "254bedcfb3e547a28b2dc802bbf012ed6",
  "reused": false,
  "display": { "width": 1280, "height": 720, "fps": 45 }
}
```

Play returns the actual workload ID and effective display. If the user/software
slot is already occupied, return that workload with `reused: true`; do not change
its settings. Front desk records the alias from requested to actual ID and checks
its reported owner/software before associating it with the account. This also
supports an explicitly mapped local user's existing game. Stop results omit
`reused` and `display`. Workload updates, not results, establish completion.

A valid command that is rejected before acceptance returns `outcome: "rejected"`,
`code` and a safe `message`; persist that negative result before replying. Repeating
it cannot turn it into a later successful launch. Reusing a recorded ID with a
different semantic payload returns `commandConflict` without replacing its record.
Malformed envelopes are protocol errors rather than durable command attempts.

Look up recorded IDs before applying new-command expiry, readiness, catalog or
profile checks. Expiry limits first acceptance; a matching recorded retry returns
its original result even after expiry. A conflict is a reconciliation/operator
error and must not turn the original accepted command into a rejected workload.

Stable rejection codes are `invalidCommand`, `invalidDisplay`, `commandExpired`,
`commandConflict`, `workloadIdUsed`, `workloadNotFound`, `nodeUnavailable`,
`catalogUnavailable`, `catalogChanged`, `softwareUnavailable`, and `userArchived`.
A runtime startup failure after acceptance is a workload failure, not a retroactive
rejection. If persistence is unavailable, return `outcome: "unavailable"` with
`code: "persistenceFailed"` when possible; make no new side effect and never present
that response as a durable rejection. Front desk keeps the outcome uncertain.

Keep commands, negative results and terminal workload records without automatic
pruning in v1. Any future retention policy must outlast delivery validity and
preserve protection against reusing old workload IDs. Reconcile retention with
snapshot bounds before sustained production use; never silently truncate state.

## Uncertain commands and recovery

`lookup` carries a fresh `requestId` and up to 32 `commandIds`. `lookup.result`
echoes that request ID and has a `results` array containing exactly one entry per
requested command ID. Each entry has `commandId`, a `status` of `unknown`,
`accepted` or `rejected`, and, for recorded commands, its original result under `result`.
Return the original result payload with its current delivery connection ID.

Command acceptance and lookup are processed in received order on the active
connection. A lookup after a sent command is a barrier: it cannot return unknown
while that earlier command is still waiting to commit. Keep the socket reader and
heartbeat handling independent of the admission worker and Docker operations.
Recheck fencing at commit time, including work queued before replacement.

A missing result means uncertain delivery, not failure. Front desk retains the
user/software slot, resynchronizes, and looks up unresolved IDs. It may resend the
same Play only if it has no evidence of prior acceptance, still desires that
launch, the original validity window remains open and readiness is current. Once
a command/workload was observed accepted, a missing record is a recovery fault;
never mint a replacement attempt or automatically relaunch the game.

Stop made while offline is durable front-desk intent, shown as pending. Do not
queue new offline Play. Create a Stop command's validity window only when first
sending it after reconciliation. If a delivered Stop expires unresolved, reconcile
and issue a new command ID for the same known nonterminal workload; keep the Stop
intent pending until terminal state is observed. Unknown targets remain unresolved
for operator recovery and must not become fictitious successful stops.

If Stop cancels an uncertain Play, stop scheduling it and remove unsent writer-queue
copies first. Serialize lookup after any Play write already in progress; if that
write's connection is uncertain, fence/resynchronize before the lookup. If the
original command was accepted, stop its actual returned workload. If lookup proves
it was never accepted, cancel its outbox entry and never resend it. The admission
barrier, writer ordering and connection fence prevent a delayed Play from arriving
after that conclusion and resurrecting it.

Front-desk and node restarts restore durable intent/command records and mark
connection observations stale until synchronization. A socket failure or credential
revocation never stops containers. Loss of Docker access is reported independently
of socket liveness. Local commands continue to use the same exclusion/cleanup rules.

## Account ownership

Wire `userId` is the stable node player-storage identity. Front desk persists an
operator-approved binding from `(nodeId, userId)` to an authenticated account.
A profile name, browser-provided ID or catalog request cannot create that binding.
Existing local IDs can be claimed explicitly without renaming their volumes; new
accounts receive a stable generated player ID before their first remote launch.
One account has one player identity per node, and each `(nodeId, userId)` identity
binds to at most one account. Binding changes require explicit migration/operator work.

Unknown IDs may still be created by the shared Play path, but only after front
desk has persisted their authorized binding. Archived node profiles block launches;
front desk must not unarchive or rename them implicitly. Locally started workloads
with no account binding stay visible to operators only. Auth/session provisioning
and remote profile administration are separate implementation work, not new wire
commands in this version.

## Timing, limits and errors

These are v1 defaults. Changing a default must update both implementations and
contract tests; the existing local startup/shutdown and sampling settings remain
node-owned.

| Setting                                                      | v1 value                                                                          |
| ------------------------------------------------------------ | --------------------------------------------------------------------------------- |
| Hello or welcome deadline                                    | 5 seconds each                                                                    |
| Full snapshot transfer deadline                              | 30 seconds                                                                        |
| Snapshot acknowledgement deadline                            | 5 seconds after end                                                               |
| WebSocket ping / missing-pong deadline                       | 15 / 45 seconds; either peer closes an unresponsive connection                    |
| Inventory/report publication and front-desk readiness expiry | 5 / 15 seconds                                                                    |
| Catalog refresh / maximum age                                | 30 / 90 seconds                                                                   |
| Command result wait and retry interval                       | 15 seconds; retry with the same ID while its validity remains open                |
| New command validity / maximum accepted future expiry        | 5 / 10 minutes                                                                    |
| Clock skew allowance for new-command expiry checks           | None initially; clocks must be synchronized, as for the current local command API |
| Frame write deadline                                         | 5 seconds                                                                         |
| Text message / snapshot page / whole logical snapshot        | 1 MiB / 256 KiB / 32 MiB, measured as encoded UTF-8 JSON                          |
| Items per snapshot page / command IDs per lookup             | At most 128 / 32                                                                  |
| JSON nesting depth (root depth 0)                            | At most 64                                                                        |
| Pending command/lookup admission queue                       | At most 64; close and recover on overflow                                         |

Use one JSON object per text message. Binary messages are unsupported. Times are
UTC RFC 3339 strings, measurements keep their existing units, and unavailable values
use null/error fields. Reject duplicate JSON keys, unknown message types and unknown
command members; ignore unknown non-command object members for additive evolution.
Required fields, identifiers, integer types and enum values are always validated.
No automatic WebSocket compression is required.

On transport errors, reconnect after 1, 2, 4, 8, 16, then 30 seconds, adding up to
20% positive jitter while keeping the maximum at 30 seconds. Reset backoff after
a successful full synchronization. Use close code 4001 for a superseded socket,
4003 for revoked authorization, 1008 for invalid protocol/binding, 1009 for oversized
messages and 1011 for transient service failure. Authentication/binding failures
pause remote retries as described above; transient failures do not exit the daemon.

An `error` message may carry `connectionId`, `code` and a safe `message` before
closing; it never stands in for a command result. Snapshot overflow or invalid
paging leaves the old view stale and blocks Play. Send an actionable error and
require recovery, rather than dropping records. Bound the outgoing queue too:
merge state upserts, keep only the latest pending health sample, and close a slow
connection when results cannot be written within the deadline. Durable records
make recovery possible without holding game resources on a socket queue.

## Implementation gap

The [shared module](../../../control-protocol/README.md) implements wire types,
individual-frame codecs and fixtures. Node state v3 persists its state-instance
identity and positive/negative command outcomes; its shared manager provides a
bounded FIFO admission queue, lookup barriers, commit-time connection fencing and
same-fetch catalog revision/version checks. Local CLI/TUI use that command history.

WSS enrollment/authentication, snapshot assembly/streaming, catalog refresh/cache
and the front-desk service/store remain to be implemented. The connection adapter
must authenticate and approve hello/welcome before activating admission, close it
on disconnect/overflow, and enforce synchronization/readiness before dispatch.
It must reuse the shared manager rather than proxy through a second launcher or
serialize local HTTP structs as the wire schema.
