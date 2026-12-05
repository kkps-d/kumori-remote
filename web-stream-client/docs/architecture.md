# Architecture

The dependency direction is `web-stream-ui → web-stream-client`. Future front-desk consumers can import the headless package directly.

## Headless browser behavior

The library owns WebRTC negotiation, ordered session settings requests, connection state, input encoding and bindings, playback attachment, capability types, statistics sampling, and frame observation. Browser APIs are accessed when the corresponding function runs, so importing the built package does not require browser globals.

`createStreamClient` accepts an `openConnection(target, signal)` connector. A new attempt cancels its predecessor; late results are closed and ignored. Disconnect aborts monitoring, removes listeners, and closes the session. Dispose also clears subscribers and permanently prevents reconnecting. Every disconnected connection has an eight-second recovery deadline that repeated notifications cannot extend. Direct connections read capabilities before WebRTC setup and observe lifecycle events through SSE. Terminal events and retained ended records close the connection and preserve the reason. SSE failures trigger a bounded status lookup without interrupting healthy media. Settings requests remain ordered; lifecycle status requests run independently. The game adapter keeps its 1.5-second availability checks. Recovery never creates another direct session automatically.

Media and input bindings use elements supplied by their caller. Every binding has explicit cleanup. The consumer must dispose bindings and statistics observers when replacing a connection or removing a view. High-frequency pointer input and frame callbacks do not pass through React rendering.

## Application choices

The UI owns routes, local-agent mute defaults, stored preferences, quality choices, thumbnails, navigation, overlays, and graph rendering. React hooks adapt headless behavior and clean it up on unmount. Page navigation disconnects the client; Strict Mode's effect probe leaves it reusable.

The legacy game adapter lives in the UI: `/api/games/instances/<id>/stream/`, temporary TURN credentials, relay-only ICE, one fresh handshake retry, availability interpretation, and same-origin telemetry opt-in. The generic HTTP connector accepts ICE configuration and a telemetry URL resolver; it knows no game routes or authentication flow. Front-desk WSS signaling is not implemented here.
