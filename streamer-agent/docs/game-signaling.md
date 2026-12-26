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
cleanup cannot affect its replacement. The receiver multiplexes bounded typed replies and session-end events independently.
It sends pings every 15 seconds with a 30-second pong deadline (45-second expiry).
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
| `controllerOffer` | `sessionId`, `controllerId`, `sdp`, `turnUrl` | Status 201 and data-only SDP answer |
| `controllerStop` | `sessionId`, `controllerId` | Status 204 after revoking that controller |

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
missed event while its record is retained. Registration uses a five-second connection deadline and reconnects after
1, 2, 4, 8, 16, then 30 seconds, plus 0–510 ms jitter. Temporary registration
errors and transport loss retry with the original bearer; 401/403/409/410 pause
until relaunch/configuration repair. Shutdown cancels retry waits. The agent
expires an idle signaling connection after 45 seconds. Losing the WebSocket
cancels its in-flight setup and ends only session IDs owned by that connection
generation, including late successful setup; independent direct/replacement
sessions remain untouched. Each direction bounds messages to 256 KiB, native
setup runs off the async reader, and the agent accepts at most 16 concurrent
requests while continuing to process pings and close frames. Writes have a
five-second deadline.

## Authenticated front-desk viewer contract

All routes below share `/api/v1/workloads/{id}/stream`. IDs resolve public launch
intents and reused actual workload aliases through the same durable mapping as
Stop. Players own workloads through their authenticated account's deployment
player identity; no host, authority, storage selection or internal endpoints are
accepted or returned.

| Method / suffix | Contract |
| --- | --- |
| GET `/status` | `{ready, reason}` safe playback availability |
| GET `/ice` | `{iceServers: [{urls, username, credential}], iceTransportPolicy: "relay"}` |
| POST `/offer` | Raw `application/sdp`; 201 SDP answer and same-origin session `Location` |
| GET `/sessions/{sessionId}` | Active information or retained ended information |
| PATCH `/sessions/{sessionId}` | JSON stream settings, same shape as direct HTTP |
| GET `/sessions/{sessionId}/stats` | Active encoding statistics |
| DELETE `/sessions/{sessionId}` | 204 viewer teardown; never workload Stop |
| GET `/sessions/{sessionId}/events` | SSE `sessionEnded`, with `{sessionId, reason}` data |

Requests use the same-origin login cookie. POST, PATCH and DELETE require the
login's `X-CSRF-Token`; supplied Origin must match the public origin on every
stream route, including reads. Offers are reauthorized before forwarding and
after completion. Current synchronized, fresh running observation, enabled
account/authority, no pending Stop and matching streamer grant/socket are
required for NEW attachment. Workload projections add `streamReady` and safe
`streamUnavailableReason` for an explicit Open stream action; these are hints,
not authorization. One offer per workload may be in flight (409 when busy).

Each viewer binds actual workload, account, LOGIN SESSION and streamer generation.
Another login, including the same account, cannot inspect or control its ID.
A new authorized offer may replace the workload's viewer. Old DELETE cannot
stop the replacement. Session lookup/ended status does not require new-attachment
readiness. Terminal records last 60 seconds and preserve the first reason,
including events received before offer completion. SSE loss and cancellation of
read-only requests do not end media. Ended mutations/stats return 404.

The receiver allows 16 pending requests per streamer, with a 30-second deadline
and five-second bounded writes. Superseded/disconnected sockets fail pending work.
Offer cancellation/deadline fences its signaling generation so late blocking
setup cannot retain capture/input. A cancelled info/stats request merely removes
its waiter. Logout, login expiry/revocation, password/role/enabled changes and
Stop end affected viewers on the 100 ms authorization check. Temporary management
staleness preserves existing sockets/media but blocks new attachments. Late
successful offers after authorization loss are stopped by ID. Viewer failures
never imply workload failure or trigger relaunch. Front-desk restart loses volatile
viewer records; durable workload grants permit streamer reconnect, then a fresh
viewer after current management synchronization.

TURN credentials use the predecessor coturn REST scheme: HMAC-SHA1 of an expiry
username with a random suffix, Base64 encoded, with ten-minute validity. Each
browser ICE request and agent offer receive distinct fresh credentials. Browser
responses never include agent credentials or the shared secret. Browser transport
must enforce `iceTransportPolicy: "relay"`; agent offers receive only authenticated
IPv4 UDP `turn://user:password@IPv4:port` (percent-encoded user/password). There
is no STUN/direct fallback. Configuration and private-file requirements live in
the [front-desk operational guide](../../front-desk/README.md#turn-and-viewer-operation).
The generic headless client retains its direct WHEP-style connector; authenticated
request integration and embedded UI belong to the following implementation step.

### Media ownership during teardown

A retained session record does not retain its capture or transport. Active media
operations hold a read lease; Stop marks the record closing, waits for those
operations, then takes and releases the media bundle before allowing replacement.
Late updates return Stopped. Bus messages are acquired inside the same lease
because a message can retain its source element. Terminal callbacks run outside
the media operation so they cannot reenter teardown while holding its lease.

Full-session teardown flushes WebRTC before unlinking or deactivating source pads.
An offer cancelled before ICE connects can leave source pushes blocked in the
transport. Stop shuts down the parent transport before joining the optional audio
worker, releasing those pushes instead of waiting on their stream locks. Optional
audio failure during an otherwise healthy session retains its separate isolation
behavior; full-session flushing applies only when that session ends. Viewer
cleanup remains scoped to its session ID and does not stop the game.

### Phone controller pairing

The viewing login uses `POST` or `DELETE /api/v1/workloads/{id}/stream/sessions/{sessionId}/controller` to issue or revoke a pairing grant. Front Desk returns `{token}` on issue, with a two-minute lifetime. The phone presents the token as a bearer credential to `POST /api/v1/controllers/{sessionId}/redeem` to obtain relay ICE configuration and the saved controller layout, and then to `POST /api/v1/controllers/{sessionId}/offer` with its data-only SDP. Each operation is single-use. Front Desk delegates the offer to the active streamer with separate agent TURN credentials and revokes the companion with its own controller ID. The grant follows the viewing login, workload, viewer session, and streamer connection. The [direct input protocol](../../docs/configurations/A/protocol.md#media-and-input) defines gamepad ownership and the companion's data messages.
