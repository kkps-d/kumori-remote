# Plexus administration extension

Status: proposed documentation baseline; no HTTP routes, capability negotiation,
extension codecs or plexus implementation exist yet.

`plexus-admin.v1` is an optional extension to the
[execution authority protocol](../B/node-protocol.md). It lets administrators
manage workers through node-plexus while the front desk retains exactly one
execution authority. Standalone node-agents do not implement this extension.
Bindings APIs are excluded. Account/player identity remains deployment-wide.

## Ownership and HTTP facade

Plexus owns worker enrollment, credentials, administrative state and placement.
The public HTTP entry point is an authenticated front-desk admin facade. It
forwards the operations below to the enrolled plexus over the existing outbound
WSS connection; no inbound LAN connection or additional public plexus listener
is required. These are plexus-owned operations, not a front-desk worker registry.
A future local plexus admin interface can use the same application operations;
its listener and operator authentication are separate implementation work.

All paths below start with `/api/v1/admin`. Normal players retain only the game
library and owned-workload APIs. Existing account/session, admin-role, CSRF and
origin checks apply to the facade. The front desk forwards typed, allowlisted
operations, never arbitrary HTTP URLs, paths or methods.

| HTTP API                 | Forwarded operation | Behavior                                                                                                                                                                                                                                                                                                |
| ------------------------ | ------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `GET /nodes`             | `nodes.list`        | Read the plexus worker inventory, including administrative state, connectivity, readiness and observation times. Bound pages to 128 records, using an opaque continuation cursor. No per-worker catalog is exposed.                                                                                     |
| `POST /nodes`            | `nodes.enroll`      | Enroll `{nodeId,stateId}` with the expected stable worker identity. Plexus creates the worker record and a unique 256-bit worker credential. Return HTTP 201 with the record and credential once. Duplicate/conflicting identity requires explicit reconciliation.                                      |
| `PATCH /nodes/{id}`      | `nodes.update`      | Set `{enabled}`. Disabled workers are excluded from new placements; existing workloads continue, with reporting, Stop and cleanup still available. This is not a drain or termination command.                                                                                                          |
| `POST /nodes/{id}/token` | `nodes.rotateToken` | Rotate that worker's credential and close its superseded worker-management connection. Return the new credential once. Existing games continue; reconcile before admitting new placement.                                                                                                               |
| `POST /nodes/{id}/play`  | `plexus.admin.play` | Request explicit placement using `{accountId,softwareId,softwareVersion,catalogRevision,display?}`. Front desk resolves the account's deployment player ID and creates the normal durable launch intent. Plexus validates the requested worker before acceptance. Return HTTP 202 for persisted intent. |

`nodeId` here identifies a worker enrolled only at plexus. Its token authenticates
worker-to-plexus management; it is distinct from the plexus-to-front-desk token,
streamer credentials and operator login. State-identity mismatches require explicit
recovery and must not silently replace the worker's history.

Explicit Play is an operator placement override. Plexus still enforces player
ownership, cluster-wide user/software exclusion, catalog revision/version,
readiness, storage access and cleanup rules. It must reject a placement that
conflicts with an existing workload; it cannot move or replace that workload,
create a second save writer, or silently choose another worker. Placement and
storage assignments are never accepted from ordinary player requests.

The front desk may display inventory returned by plexus, but cannot independently
edit it or select a substitute worker. Worker changes must pass through plexus.
The base deployment catalog and deployment-level player IDs are unchanged.

## Capability negotiation

A plexus may advertise the optional member below in its base `hello`. Front desk
selects supported extensions in its `welcome` using the same member:

```json
{
  "extensions": ["plexus-admin.v1"]
}
```

This is a handshake fragment, not a complete message. Negotiation succeeds only
when the enrolled and authenticated authority has `kind: "plexus"` and both peers
include the exact extension version. Advertisement alone is insufficient.
Negotiation is scoped to the current connection and repeated after reconnect;
unknown extension names are not selected. The base protocol remains usable when
the extension is absent.

Standalone authorities neither advertise nor negotiate this extension. The admin
facade routes are unavailable (HTTP 404) for standalone deployments and plexus
connections that have not negotiated support. When the authority is disconnected
or synchronizing, forwarding returns HTTP 503 instead; admin mutations are not
newly queued offline. A previous connection's capability cannot authorize a new connection.

The current shared Go codecs ignore additive handshake members and reject unknown
message types. Implementing this extension later requires explicit negotiation,
validation and message support; this document does not enable it in existing code.

## Forwarding messages

Extension messages use the base connection's `connectionId`, fencing, deadlines,
frame limits and bounded queues. Plexus rejects unnegotiated extension traffic.
Worker administration must not block heartbeat handling or base workload reports.

`plexus.admin.request` carries a fresh `requestId`, one of the four `nodes.*`
operations above, optional target `nodeId`, and a typed `payload`. `nodes.list`
accepts bounded pagination fields. Mutations additionally carry a stable
`commandId` and `expiresAt`, generated and persisted before submission. Payloads
are specific to the operation; unknown mutation members are rejected.

For example, a forwarded enable/disable operation would be:

```json
{
  "type": "plexus.admin.request",
  "connectionId": "connection-1",
  "requestId": "delivery-1",
  "commandId": "operation-1",
  "expiresAt": "2026-12-17T09:05:00Z",
  "operation": "nodes.update",
  "nodeId": "worker-1",
  "payload": { "enabled": false }
}
```

The IDs and time are illustrative. Front desk requires `Idempotency-Key` for HTTP
mutations and durably maps it to the semantic request and plexus command ID. A
transport retry gets a new correlation `requestId` but retains the mutation ID,
original validity window, target and payload. Plexus persists registry changes
and their outcomes atomically before replying. It checks existing outcomes before
new-command expiry and rejects conflicting reuse without replacing history.

`plexus.admin.result` echoes the correlation ID and, for mutations, the command
ID. It carries the operation's HTTP `status` and typed `body`, or a safe error.
HTTP 200/201 on registry operations means the plexus record change committed;
worker connectivity/readiness is observed separately. Persistence failures are
unavailable/uncertain outcomes, not durable rejections or permission to repeat a
credential-changing operation with a fresh ID.

`plexus.admin.lookup` and `plexus.admin.lookup.result` resolve uncertain registry
mutations by stable command ID, using the base lookup's batch bound and ordered
admission-barrier semantics. Results distinguish unknown, completed and rejected
operations. Reconnect rechecks the current authority and capabilities, then looks
up uncertain IDs before retrying a still-desired mutation. Reads are safe to issue
again. An HTTP or WSS timeout never proves a mutation failed.

For explicit placement, use `plexus.admin.play` with `connectionId`, target
`nodeId` and the base Play `command` object. Front desk replaces `accountId` with
the authorized deployment `userId`; plexus does not receive account passwords or
sessions. The target is part of the command's semantic identity: retrying an ID
with another worker is a conflict. Keep this target outside the base Play schema
and outside worker-facing commands. Plexus persists its placement decision and
downstream command mapping before dispatch.

The normal `result`, workload reports and base `lookup` recover these Play
commands. Acceptance remains distinct from running. A matching existing workload
on the requested worker may be reused under the base rules; an occupied slot on
another worker is a durable placement rejection. Stop continues to target the
actual workload through the base protocol, with the normal cancellation and
pending offline Stop behavior. There is no new restart or worker-wildcard Stop.

## Credentials and acceptance

Worker credentials may appear only in the live, authenticated operator response
that issues them. They never enter base snapshots, worker lists, logs, durable
front-desk HTTP response caches or lookup results. Plexus retains credential
digests and non-secret issuance outcomes. If a credential-bearing reply is lost,
lookup can confirm completion but cannot reproduce the secret; a retry returns
an explicit credential-unavailable outcome. The operator must request a fresh,
explicit rotation with a new mutation ID. Lost delivery must not silently rotate
again or expose an unrelated credential.

Future implementation acceptance must cover:

- Both sides negotiating support; absent/unknown support and standalone peers
  never enabling these routes; ordinary players rejected from admin operations.
- Front-desk forwarding without an independently mutable worker registry; bounded
  inventory pages and retained offline worker records with observation ages.
- Enrollment, credential rotation/revocation, changed worker state identity and response loss,
  idempotent registry mutations, conflicts and restart recovery on both peers.
- Enabled-state changes preserving games; reconnect fencing and delayed old-peer
  messages; slow/oversized traffic leaving base reporting responsive.
- Explicit placement preserving deployment player identity, existing workloads,
  save ownership and exclusion; uncertain acceptance never launching elsewhere.

Bindings, per-worker catalogs, general resource management, worker storage/network
assignment formats and the downstream worker protocol remain outside this extension.
