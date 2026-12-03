# Usage and lifecycle

```ts
import {
  createStreamClient,
  attachStreamPlayback,
  attachRemoteInput,
} from "@kumori/web-stream-client"

const client = createStreamClient()
let detachView = () => {}
let attachedConnection: AgentConnection | undefined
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

The element names and `showEnableAudioAction` above are supplied by the host application. Make the stage focusable and provide an accessible way to leave input capture. Call the playback binding's `setMuted(false)` directly within a user gesture to enable audio. Read capabilities through `connection.getStreamInfo()` before enabling unsupported input or settings controls.

`subscribe` returns an unsubscribe function. Snapshots are stable until a state change. Connection targets are strings interpreted by the connector; they need not be network addresses for a custom connector. An optional connection `isAvailable(signal)` probe lets an adapter report the application has ended. Availability request failures retain the existing assumption that the application may still be running.

Call `disconnect` for a reusable client, `dispose` for its final teardown. Both close active sessions and cancel pending attempts. A connector must honor cancellation where possible and close any session it created before rejecting. The HTTP connector deliberately waits for an in-flight offer response after cancellation so it can delete the session the agent may have created.

Playback disposal invalidates pending autoplay attempts and detaches only its own stream. Input disposal removes listeners, cancels pending movement, and releases held input. Change mouse/touch modes by disposing and rebinding; change only the send rate with `binding.sender.setRate(rateHz)`.

Statistics and frame observation are opt-in. Stop each observer before replacing its connection or media element. Browser and encoding polling are independent; slow encoding requests cannot block browser statistics. Frame observation resets when the page visibility changes and returns an empty stop function when frame callbacks are unsupported. Missing capabilities and statistics remain unavailable rather than breaking playback.
