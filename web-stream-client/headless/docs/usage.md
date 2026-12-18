# Usage and lifecycle

```ts
import {
  createStreamClient,
  attachStreamPlayback,
  attachRemoteInput,
  type StreamerAgentConnection,
} from "@kumori/web-stream-client"

const client = createStreamClient()
let detachView = () => {}
let attachedConnection: StreamerAgentConnection | undefined
const unsubscribe = client.subscribe(() => {
  const state = client.getSnapshot()
  const connection = "connection" in state ? state.connection : undefined
  if (connection === attachedConnection) return
  detachView()
  attachedConnection = connection
  detachView = () => {}
  if (!connection) return
  const playback = attachStreamPlayback(videoElement, connection.stream, {
    muted: true,
    onChange: ({ blocked }) => showEnableAudioAction(blocked),
  })
  const input = attachRemoteInput({
    connection,
    stage: stageElement,
    video: videoElement,
    mouse: "absolute",
    touch: "trackpad",
    rateHz: 125,
    onLeaveKeyboard: () => disconnectButton.focus(),
  })
  detachView = () => {
    input.dispose()
    playback.dispose()
  }
})
await client.connect("localhost:8080")
// On removal: detachView(); unsubscribe(); client.dispose().
```

The element names and `showEnableAudioAction` above are supplied by the host application. Make the stage focusable and provide an accessible way to leave input capture. Call the playback binding's `setMuted(false)` directly within a user gesture to enable audio. Use `getStreamerAgentCapabilities(address, signal)` for preflight information and `connection.getStreamInfo()` for active settings. Treat nullable capabilities as unknown; enable device-specific controls only after support is confirmed.

`subscribe` returns an unsubscribe function. Snapshots are stable until a state change. Connection targets are strings interpreted by the connector; they need not be network addresses for a custom connector. An optional connection `isAvailable(signal)` probe lets an adapter report the application has ended. Availability request failures retain the existing assumption that the application may still be running.

Call `disconnect` for a reusable client, `dispose` for its final teardown. Both close active sessions and cancel pending attempts. A connector must honor cancellation where possible and close any session it created before rejecting. The HTTP connector deliberately waits for an in-flight offer response after cancellation so it can delete the session the streamer agent may have created.

Playback disposal invalidates pending autoplay attempts and detaches only its own stream. Input disposal removes listeners, cancels pending movement, and releases held input. Change mouse/touch modes by disposing and rebinding; change only the send rate with `binding.sender.setRate(rateHz)`.

Statistics and frame observation are opt-in. Stop each observer before replacing its connection or media element. Browser and encoding polling are independent; slow encoding requests cannot block browser statistics. Frame observation resets when the page visibility changes and returns an empty stop function when frame callbacks are unsupported. Unknown capabilities and missing statistics do not prevent playback.

## Direct session lifecycle

`connectToStreamerAgent` reads capabilities before creating WebRTC and observes the returned
session through SSE. `createStreamClient` exposes terminal reasons in its `ended`
state. A caller using the connection directly can subscribe with
`connection.subscribeSessionEnded?.(listener)`; unsubscribe during cleanup.

SSE errors and WebRTC disconnections trigger a deduplicated session lookup with a
three-second timeout, independently of settings requests. Healthy media survives
an SSE error. A disconnected connection gets eight seconds to recover; repeated
notifications do not reset the deadline. Ended sessions and transport failures
require a manual connection attempt. Closing uses a bounded best-effort DELETE.

## Authenticated HTTP adapters

`connectHttpSession(offerUrl, signal, rtcConfiguration, options)` accepts a generic
`request` fetch hook for offers (including capture retries), information, settings,
statistics, telemetry and session deletion, including successful replies arriving
after cancellation. Cleanup uses its own short timeout and keepalive, independently
of the cancelled setup signal. Capture retries retain the same offer for 90 seconds
and apply only to 503 with `Retry-After: 1`.

Set `observeSession: true` to enable retained status and SSE without direct-agent
capability preflight. `validateSessionUrl` runs before following a returned Location
for observation or cleanup. Authenticated adapters must constrain URLs to their
trusted endpoint, reject redirects, and keep tokens out of SSE URLs. EventSource
uses normal cookie authentication; an SSE error checks retained status without
ending healthy media. Product authorization and workload routing belong to adapters.
