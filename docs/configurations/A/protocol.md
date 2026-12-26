# Direct streaming protocol

For installation and first connection, start with the [deployment guide](README.md).

In configuration A, the client runs in a browser. It uses HTTP for signaling and
session control, SSE for lifecycle events, and WebRTC for video, audio, and input.
Video uses H.264, and optional audio uses Opus. This configuration has no
authentication, signaling proxy, TURN relay, or microphone input from the client.

```mermaid
flowchart LR
    Client["web-stream-client"] -->|"HTTP signaling"| Agent["streamer-agent"]
    Agent -->|"WebRTC video and audio"| Client
    Client -->|"WebRTC input"| Agent
```

## Startup and sessions

Read `/capabilities` before offering a session. Each authorization attempt has a 60-second deadline. The agent retries unresolved checks without interrupting active streams or discarding known results. A timeout leaves dependent capabilities unknown. A successful offer starts streaming with configured defaults and replaces any existing viewer. Apply the SDP answer, then use the returned session URL for settings and lifecycle events.

A probe that receives no buffers leaves encoder availability unknown; missing factories and explicit pipeline errors remain unavailable. If no encoder is usable yet because a probe has no data, the offer returns `503` with `Retry-After: 1` and no session. The client keeps its peer and SDP offer, retrying after one second for a 90-second retry budget. Cancellation stops further attempts and deletes any session returned by an in-flight successful offer. Exhaustion reports that capture did not become ready; it does not report missing hardware. An in-flight attempt may finish after the retry budget.

## HTTP API

| Request                     | Success                                                                          |
| --------------------------- | -------------------------------------------------------------------------------- |
| `GET /capabilities`         | `200`, JSON capability snapshot, including unresolved values                     |
| `POST /offer`               | `201`, SDP answer and `Location: /sessions/{id}`                                 |
| `GET /sessions/{id}`        | `200`, JSON active session information or a retained record for an ended session |
| `GET /sessions/{id}/events` | `200`, SSE; `204` for unknown or expired sessions                                |
| `PATCH /sessions/{id}`      | `200`, updated JSON session information                                          |
| `GET /sessions/{id}/stats`  | `200`, JSON encoding counters                                                    |
| `DELETE /sessions/{id}`     | `204`, no body                                                                   |

The client sends offers as raw SDP with `Content-Type: application/sdp` and
settings updates as `application/json`. It resolves the returned `Location`
relative to the offer URL. The agent allows cross-origin requests through CORS
and exposes `Location` and `Retry-After` so the separately hosted client can read them.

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

Capability snapshots, active session lookups, and successful settings updates share these fields. Capability lookups return `200` even after authorization times out. Active sessions refresh cached values from actual capture.

| Shared field                                                             | Meaning or shape                                                                                         |
| ------------------------------------------------------------------------ | -------------------------------------------------------------------------------------------------------- |
| `protocolVersion`                                                        | `1`                                                                                                      |
| `codecs`                                                                 | `{video: ["H264"], audio: ["opus"]}`                                                                     |
| `inputMessages`                                                          | Supported message names from the input table below                                                       |
| `configuredLimits`                                                       | `{maxResolution: {width, height}, framerate, bitrateKbps}`; a null dimension means no configured ceiling |
| `defaults`                                                               | `{framerate, bitrateKbps}`                                                                               |
| `sessionEvents`                                                          | `"sse"`                                                                                                  |
| `source`                                                                 | `{width, height}` in pixels, or `null` if unknown                                                        |
| `encoders`                                                               | Array of `{id, label, available, unavailableReason}`, or `null` if unresolved                            |
| `audioAvailable`, `inputAvailable`, `touchSupported`, `gamepadSupported` | `true`, `false`, or `null` if unknown                                                                    |
| `audioUnavailableReason`, `inputUnavailableReason`                       | Explanation when the corresponding availability is `false`; otherwise `null`                             |

For encoders, `null` means discovery is unresolved and `[]` means no options were found. An entry’s `available` can be `null`. Only `false` supplies an unavailability reason. Codecs and message names describe protocol support. Configured limits are ceilings, independent of measured performance or display refresh rate.

Only active session responses include these fields:

| Session field | Meaning or shape                                        |
| ------------- | ------------------------------------------------------- |
| `state`       | `"active"`                                              |
| `settings`    | `{width, height, framerate, bitrateKbps, encoder}`      |
| `limits`      | `{resolution: {width, height}, framerate, bitrateKbps}` |

Resolution fits the source within configured bounds and encoder constraints. PATCH changes only supplied settings, without SDP renegotiation. Select an available encoder ID and derive resolution and FPS choices from the source and session limits.

## Lifecycle events and reconnects

The agent sends lifecycle events as UTF-8 text with
`Content-Type: text/event-stream` and `Cache-Control: no-store`. Each event ends
with a blank line:

```text
event: sessionEnded
data: {"sessionId":"example-session","reason":"replaced"}

```

End reasons are `replaced`, `userDisconnected`, `agentShutdown`, `captureFailed`, and `connectionLost`. On replacement, the agent records the reason and emits the event before stopping capture and releasing held input. A slow subscriber must not block shutdown indefinitely.

- **Retention:** For 60 seconds, a session lookup returns a record such as `{"sessionId":"example-session","state":"ended","reason":"replaced"}`. Late or reconnecting SSE subscribers receive the event and the response closes. After expiry, lookup returns `404` and SSE returns `204`.
- **Status checks:** An SSE error or WebRTC disconnect triggers a session lookup with a timeout. A `404` means the session is gone. Healthy media continues through an SSE failure. SSE may reconnect and the agent may send idle comment heartbeats.
- **Recovery:** WebRTC `disconnected` starts one eight-second deadline. Repeated notifications cannot extend it. Recovery cancels it. On expiry, `failed`, or `closed`, close the connections and attempt a bounded DELETE.
- **Terminal state:** An end event or ended record terminates recovery immediately. Surface the reason and close the peer connection and SSE subscription. Starting another session requires a manual retry because a successful offer replaces the current viewer.

## Media and input

Before sending the SDP offer, the client creates receive-only video and audio
transceivers and a reliable, ordered `input` data channel. It gathers ICE
candidates before sending the offer, so signaling uses one offer/answer exchange
without trickle ICE. The offer must include H.264 so the agent can match its RTP
payload type and profile. Media flows from the agent to the client, and the
`input` channel carries JSON text messages:

| Message example                                                           | Meaning                                                                                 |
| ------------------------------------------------------------------------- | --------------------------------------------------------------------------------------- |
| `{"type":"move","x":0.5,"y":0.5}`                                         | Absolute position within video content, excluding letterboxing                          |
| `{"type":"moveBy","dx":10,"dy":-5}`                                       | Relative movement in pixels                                                             |
| `{"type":"button","button":0,"down":true}`                                | DOM button: left `0`, middle `1`, right `2`                                             |
| `{"type":"wheel","dx":0,"dy":120}`                                        | Scroll; 120 units/notch, positive right/down                                            |
| `{"type":"key","code":"KeyW","down":true}`                                | Physical key using `KeyboardEvent.code`                                                 |
| `{"type":"touch","contacts":[{"id":1,"x":0.5,"y":0.5}],"canceled":false}` | Full active contact set; missing IDs lift; cancellation defaults to false               |
| `{"type":"releaseAll"}`                                                   | Release keys/buttons, cancel touches, and neutralize the gamepad                        |
| `{"type":"gamepadProfile","requestId":"request-1","profile":"dualsense"}` | Switch the workload controller; omit `profile` to read its current device               |
| `{"type":"gamepad","state":null}`                                         | Neutralize the controller; a non-null full state supplies buttons, sticks, and triggers |
| `{"type":"cursor","visible":false}`                                       | Show/hide the captured cursor                                                           |

The `x` and `y` coordinates use normalized values from `0` to `1`, while other
numeric mouse/keyboard/touch fields are integers. Controller axes and triggers are fractional. Setting `canceled` to `true` cancels touches.
Clients can emulate mouse input when native touch is unavailable. The client
releases held input when it loses focus or disconnects, and the agent releases
it when the session or input channel closes.

A `gamepad` state contains `buttons`, `left_stick`, `right_stick`, `left_trigger`, and `right_trigger`, using the [virtual-gamepad state ranges and button names](../../../virtual-gamepad/README.md#local-http-api). Those fields are required. Optional `gyroscope: [x, y, z]` supplies angular velocity in degrees per second (each −1600 to 1600) for DualSense; omission means zero rotation. Duplicate/unknown buttons, opposing D-pad directions, and out-of-range values are rejected. Missing `gamepadSupported` on older agents means unavailable.

Linux controller input is opt-in: set `KUMORI_GAMEPAD_PORT` to the workload-local virtual-gamepad service's loopback port and attach its controller before connecting. The controller fixture launcher exports this automatically. The agent forwards ordered frames with the service's current device generation and a fixed one-second lease. Clients renew held state every 250 ms. Profile selection uses the service’s generation-checked `PUT /device`; the controller service owns device creation. Switching through the input channel keeps the viewer connected. Bridge failures still require reconnecting. Closing the channel/session finishes a neutral reset before replacement. Service failure still releases input through lease expiry. Windows currently advertises no controller backend.

Controller profile commands accept `xbox360` or `dualsense` and a `requestId` string of at most 64 characters. Replies on the input channel have `{ "type": "gamepadProfile", "requestId": "request-1", "profile": "dualsense", "generation": 2, "error": null }`. Opening the channel also announces the current device with an empty request ID. A failed request reports the confirmed retained profile and an error, or null profile/generation when unavailable. The agent releases old input, selects the device, and resets the new generation before acknowledging. Stale-generation errors from frames sent before a successful switch are discarded. Clients pause controller senders during selection, resume only after confirmation, and require fresh input rather than replaying held state. Profiles belong to the workload and are independent of user layouts.

An active session with `controllerCompanion: true` accepts `companionInvite` on its viewer input channel and returns `{ type: "companionInvite", token }`. Redeem the token once with `POST /sessions/{id}/controller/offer`, a bearer Authorization header, and an `application/sdp` offer containing one ordered, reliable data channel named `controller`. The answer has status 201. Send full `gamepad` updates and periodic `companionPing` messages after the agent's `companionReady` event. The agent replies to pings with `companionPong` and releases the companion after two seconds without liveness. The viewer observes `companionStatus` with `connected` and `generation`, sends `companionResume` with that generation after release, and can cancel pairing with `companionRevoke`. See [phone pairing](../../../web-stream-client/headless/docs/controller.md#pair-a-phone-with-a-viewer) for usage.

For gamescope gaming-mouse support, the agent sends
`{"type":"gamingMouseState","mode":"relative"}` on the same channel. The mode
can be `relative`, `absolute`, or `unavailable`.
