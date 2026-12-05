# Game-service WebSocket signaling

Set `GAME_STREAM_AGENT_URL` and `GAME_STREAM_LAUNCH_TOKEN` together to register
the agent with a game service. The URL must use WSS, or WS with a private or
loopback IPv4 address, and a path starting with `/api/agents/connect/`. The token
is a 64-character hexadecimal bearer token sent in the upgrade's Authorization
header. Registration does not require direct HTTP signaling to be enabled.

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

The game-service receiver and browser adapter must be updated separately to
consume events and terminal records; they are outside this module's implementation.
