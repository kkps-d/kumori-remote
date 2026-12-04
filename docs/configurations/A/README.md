# A: Direct streaming protocols

In configuration A, the client runs in a browser. It uses HTTP for signaling and
session control, SSE for lifecycle events, and WebRTC for video, audio, and input.
Video uses H.264, and optional audio uses Opus. This configuration has no
authentication, signaling proxy, TURN relay, or microphone input from the client.

## Startup and sessions

At startup, the agent temporarily starts screen capture to check the source
resolution, encoders, audio, input, and touch support. It caches the results for
its lifetime and releases the resources once the checks finish. Windows and
gamescope do not require a capture-selection dialog. GNOME requests authorization
through its portal, and the agent saves a restore token for later use. GNOME's
sharing indicator disappears when screen capture stops.

Each authorization attempt times out after **60 seconds**. If this happens during
startup, the agent continues with unresolved capabilities marked as unknown. It
retries those checks before a connection or during stream setup, preserving the
results it already knows.

The agent runs capability checks one at a time while continuing to handle other
requests, and it does not interrupt an active stream. Later checks refresh the
cache. These checks do not keep devices or encoders reserved.

To connect, the client reads `/capabilities`, creates a WebRTC connection, and
sends an SDP offer to `/offer`. The agent starts screen capture using the restore
token where supported and begins encoding with the configured defaults. It
returns an SDP answer and a session URL if startup succeeds, or an HTTP error if
authorization or capture startup fails.

After applying the SDP answer, the client uses the session URL to read settings
and subscribe to that session's lifecycle events. Each agent allows one client,
so a new valid session replaces the current one. When the session ends, screen
capture stops and the agent keeps only its cached capabilities and restore token
while idle.

## HTTP API

| Request | Success |
| --- | --- |
| `GET /capabilities` | `200`, JSON capability snapshot, including unresolved values |
| `POST /offer` | `201`, SDP answer and `Location: /sessions/{id}` |
| `GET /sessions/{id}` | `200`, JSON active session information or a retained record for an ended session |
| `GET /sessions/{id}/events` | `200`, SSE; `204` for unknown or expired sessions |
| `PATCH /sessions/{id}` | `200`, updated JSON session information |
| `GET /sessions/{id}/stats` | `200`, JSON encoding counters |
| `DELETE /sessions/{id}` | `204`, no body |

The client sends offers as raw SDP with `Content-Type: application/sdp` and
settings updates as `application/json`. It resolves the returned `Location`
relative to the offer URL. The agent allows cross-origin requests through CORS
and exposes `Location` so the separately hosted client can read it.

The agent returns `400` for invalid offers or settings, `415` for an unsupported
content type, and `500` for capture or encoding failures. Error responses may
include a text explanation. Session lookups return `404` for unknown or expired
records. Updates, statistics, and deletion return `404` for unknown or ended
sessions.

The statistics response, such as
`{"totalEncodeTimeMs":1250.5,"framesEncoded":300}`, reports cumulative encoding
time and the number of encoded frames. Encoding time includes queueing between
encoder input and output, and the counters continue across encoder changes
within a session. Clients calculate interval averages from successive samples
and obtain browser playback and network statistics through `getStats()`.

## Agent and session information

The responses from `GET /capabilities`, active session lookups, and successful
settings updates share the fields below. Capability requests use cached values
and retry unresolved checks within the authorization deadline. They return
`200` even if authorization times out, leaving those values unknown. Active
session responses refresh the cache with the results of actual capture checks.

| Shared field | Meaning or shape |
| --- | --- |
| `protocolVersion` | `1` |
| `codecs` | `{video: ["H264"], audio: ["opus"]}` |
| `inputMessages` | Supported message names from the input table below |
| `configuredLimits` | `{maxResolution: {width, height}, framerate, bitrateKbps}`; a null dimension means no configured ceiling |
| `defaults` | `{framerate, bitrateKbps}` |
| `sessionEvents` | `"sse"` |
| `source` | `{width, height}` in pixels, or `null` if unknown |
| `encoders` | Array of `{id, label, available, unavailableReason}`, or `null` if unresolved |
| `audioAvailable`, `inputAvailable`, `touchSupported` | `true`, `false`, or `null` if unknown |
| `audioUnavailableReason`, `inputUnavailableReason` | Explanation when the corresponding availability is `false`; otherwise `null` |

An encoder's `available` field can also be `null`, and `unavailableReason` is
populated only when availability is `false`. An empty encoder array means the
checks found no options, while `null` means discovery is unresolved. An
authorization timeout leaves dependent values unknown rather than unavailable.
Supported codecs and messages describe the protocol, while availability
describes the devices. Configured limits set the allowed output range rather
than reporting measured performance or the display's refresh rate.

Active session responses also include these fields:

| Session field | Meaning or shape |
| --- | --- |
| `state` | `"active"` |
| `settings` | `{width, height, framerate, bitrateKbps, encoder}` |
| `limits` | `{resolution: {width, height}, framerate, bitrateKbps}` |

These fields are absent from capability responses. The effective resolution is
the source scaled to fit the configured bounds, and requested sizes must also
satisfy the encoder's constraints.

A PATCH request can change any subset of settings, and omitted fields keep their
current values. The encoder ID must identify an available entry. Changes take
effect without SDP renegotiation, and the client derives its resolution and FPS
choices from the source and session limits.

## Lifecycle events and reconnects

The agent sends lifecycle events as UTF-8 text with
`Content-Type: text/event-stream` and `Cache-Control: no-store`. Each event ends
with a blank line:

```text
event: sessionEnded
data: {"sessionId":"example-session","reason":"replaced"}

```

The reason is one of `replaced`, `userDisconnected`, `agentShutdown`,
`captureFailed`, or `connectionLost`. When replacing a client, the agent records
the ended session and sends the event before stopping screen capture and
releasing held input. A slow subscriber must not delay shutdown indefinitely.

The agent keeps ended session records in memory for **60 seconds**. During that
time, `GET /sessions/{id}` returns a record such as
`{"sessionId":"example-session","state":"ended","reason":"replaced"}`.
If a client subscribes late or reconnects to SSE, the agent sends the
`sessionEnded` event and closes the response. This also covers a client replaced
before it could subscribe. Once the record expires, the session endpoint returns
`404` and the events endpoint returns `204`.

When the client receives a `sessionEnded` event or ended session record, it
displays the reason and closes its peer connection and `EventSource`. It must not
create another session automatically. SSE can reconnect its event subscription,
and the agent can send comment heartbeats while idle. See the
[SSE standard](https://html.spec.whatwg.org/multipage/server-sent-events.html).

If WebRTC enters `disconnected`, the client waits up to **8 seconds** for the
connection to recover. Repeated disconnect notifications do not extend that
deadline, and recovery cancels it. If the deadline expires or WebRTC enters
`failed` or `closed`, the client closes its connections and attempts to delete
the session without waiting indefinitely. It then offers a manual Retry. A
`sessionEnded` event ends the wait immediately.

If SSE fails or WebRTC disconnects, the client checks the session endpoint using
an HTTP request with a timeout. A `404` means the session is gone, but SSE
failure alone does not end healthy media. Crashes and network failures can lose
both notifications and session records, so the client still needs its connection
timeout.

## Media and input

Before sending the SDP offer, the client creates receive-only video and audio
transceivers and a reliable, ordered `input` data channel. It gathers ICE
candidates before sending the offer, so signaling uses one offer/answer exchange
without trickle ICE. The offer must include H.264 so the agent can match its RTP
payload type and profile. Media flows from the agent to the client, and the
`input` channel carries JSON text messages:

| Message example | Meaning |
| --- | --- |
| `{"type":"move","x":0.5,"y":0.5}` | Absolute position within video content, excluding letterboxing |
| `{"type":"moveBy","dx":10,"dy":-5}` | Relative movement in pixels |
| `{"type":"button","button":0,"down":true}` | DOM button: left `0`, middle `1`, right `2` |
| `{"type":"wheel","dx":0,"dy":120}` | Scroll; 120 units/notch, positive right/down |
| `{"type":"key","code":"KeyW","down":true}` | Physical key using `KeyboardEvent.code` |
| `{"type":"touch","contacts":[{"id":1,"x":0.5,"y":0.5}],"canceled":false}` | Full active contact set; missing IDs lift; cancellation defaults to false |
| `{"type":"releaseAll"}` | Release keys/buttons and cancel touches |
| `{"type":"cursor","visible":false}` | Show/hide the captured cursor |

The `x` and `y` coordinates use normalized values from `0` to `1`, while other
numeric input fields are integers. Setting `canceled` to `true` cancels touches.
Clients can emulate mouse input when native touch is unavailable. The client
releases held input when it loses focus or disconnects, and the agent releases
it when the session or input channel closes.

For gamescope gaming-mouse support, the agent sends
`{"type":"gamingMouseState","mode":"relative"}` on the same channel. The mode
can be `relative`, `absolute`, or `unavailable`.
