# Game-service WebSocket signaling

Set `GAME_STREAM_AGENT_URL` and `GAME_STREAM_LAUNCH_TOKEN` together to register
the agent with a game service. The URL must use WSS, or WS with a private or
loopback IPv4 address, and a path starting with `/api/agents/connect/`. The token
is a 64-character hexadecimal bearer token sent in the upgrade's Authorization
header. Registration does not require direct HTTP signaling to be enabled.

## Configuration B registration contract

The standalone node prepares a random 256-bit secret before creating each new
workload container. Its bearer representation is 64 lowercase hexadecimal ASCII
characters. The digest is **SHA-256 of those exact 64 ASCII bytes**, encoded as
64 lowercase hexadecimal characters (not SHA-256 of decoded random bytes).
Digest comparisons use constant-time comparison. The secret stays in private
node state and the container environment; it never enters workload models,
management frames, command history, player APIs or logs. Docker receives the
legacy variables through a mode-0600 temporary environment file, removed after
creation succeeds or fails. Catalog entries cannot set either variable.

Node preparation is local and works while the front desk is unreachable. The
persisted registration URL and secret survive retries/restarts. Containers
created before this behavior, or without a configured upstream registration
URL, must be stopped and relaunched to adopt registration; no credentials are
injected into existing containers. Changing the upstream URL also requires
relaunch. Local player volumes and identities remain unchanged.

After management synchronization an independent retry worker sends
`PUT /api/v1/authority/streamers/{workloadId}` with JSON
`{"tokenHash":"<digest>"}`. It authenticates with the shared execution-authority
bearer credential and `X-Kumori-Connection-Id`. The receiver requires the current
acknowledged, synchronized connection and coherent fresh nonterminal workload
observation. It returns 204 for a new grant or the same digest, 401 for rejected
authority authentication, and 409 for fencing, workload or grant conflicts.
Publication never blocks command/result delivery and retries every second with
a bounded request timeout. Management WSS payloads remain unchanged.

The front desk stores only the digest, bound to authority ID, state ID and the
actual local workload identity/owner. Grants survive socket loss and service
restart. Persisted Stop and coherent terminal observations leave permanent
revocation tombstones, including when Stop precedes publication. Stop resolves
public intent IDs to actual/reused workload IDs. Missing workloads, stale or
incomplete inventory and management socket loss do not imply termination.
Authority disablement and explicit ownership conflicts fail closed.

`GET /api/agents/connect/{workloadId}` upgrades only after authenticating the
bearer secret against a retained grant. Pre-upgrade statuses are:

| Status | Meaning / reconnect policy |
| --- | --- |
| 101 | Authenticated streamer connected |
| 401 | Malformed/missing bearer or known-grant secret mismatch; pause |
| 403 | Authority absent or disabled; pause |
| 404 | Workload not yet observed/known; retry without upgrading |
| 409 | Grant/observation identity or ownership conflict; pause |
| 410 | Stopping, terminal or revoked workload; pause |
| 503 | Known starting/live workload or pending launch intent awaiting a grant, or persistence unavailable; retry |

A valid retained grant permits registration after a front-desk restart before
management reconnects. Temporary inventory failure or staleness preserves that
socket. New viewer attachment must still wait for fresh management
synchronization. A replacement socket receives a new generation; old frames and
cleanup cannot affect its replacement. The current receiver drains bounded
frames without processing replies/events; request forwarding, viewer sessions,
heartbeat/reconnect policy and TURN belong to the next implementation step.
Revocation/disablement closes connected sockets on the receiver's bounded
100 ms authorization check. No registration or playback disconnect stops a game.

## Requests and replies

The service sends JSON requests with a `requestId` and an `operation`:

| Operation | Additional fields | Result |
| --- | --- | --- |
| `offer` | `sdp`, `turnUrl` | Status 201, SDP answer, and the new `sessionId` |
| `info` | `sessionId` | Status 200 and active or terminal session JSON |
| `stats` | `sessionId` | Status 200 and encoding statistics for an active session |
| `update` | `sessionId`, `settings` | Status 200 and updated active-session JSON |
| `stop` | `sessionId` | Status 204 after stopping the session |

Replies contain the matching `requestId`, numeric `status`, string `body`, and
`sessionId` (non-null only for a successful offer). The body holds SDP, serialized
JSON, or an error message depending on the operation and status.

`info` returns the same session information as direct HTTP. For 60 seconds after
a session ends, its body contains `sessionId`, `state: "ended"`, and `reason`.
Unknown or expired IDs return 404. Statistics, updates, and stop requests for
ended sessions also return 404.

## Session-end events

The agent pushes an unsolicited event when a session created through this
WebSocket ends:

```json
{"event":"sessionEnded","sessionId":"<session ID>","reason":"captureFailed"}
```

Events have no `requestId`. Receivers must distinguish them from replies using
the `event` field and associate them with a viewer using `sessionId`. An event
can arrive while another request is in flight, including before a stop reply.
The successful offer reply is sent before its session's end event.

Reasons match direct HTTP/SSE: `replaced`, `userDisconnected`, `agentShutdown`,
`captureFailed`, and `connectionLost`. The first reason is retained, and each
session produces at most one end event per connection. Direct sessions created
outside this WebSocket do not produce events on it.

Notifications and SSE observe the same resource-free lifecycle records. A slow
WebSocket cannot hold capture or input resources open. Graceful shutdown drains
pending replies and end events before closing, with a two-second process-level
limit. Delivery is best-effort if the connection fails; use `info` to recover a
missed event while its record is retained. Registration currently makes one
connection attempt and does not reconnect automatically. Losing the WebSocket
ends its relayed session while leaving an independent direct session running.

The front-desk forwarding layer and browser adapter must consume these events
and terminal records when viewer sessions are implemented.
