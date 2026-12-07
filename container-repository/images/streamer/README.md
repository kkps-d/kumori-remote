# Streaming runtime

Build the base and display images first. From the repository root:

```sh
docker build --build-context streamer=./streamer-agent \
  -t kumori/streamer:dev container-repository/images/streamer
```

The image builds this checkout's `streamer-agent` with its lockfile and Rust
1.100.0, rather than depending on a sibling checkout. `start-streamer` wraps an
application in the display session and starts the agent against gamescope's
PipeWire node and EIS socket. Audio uses `containerz-game-audio`.

Existing `CONTAINERZ_AGENT_PORT`, `CONTAINERZ_AGENT_BIND_ADDRESS`,
`CONTAINERZ_STREAM_CURSOR`, `CONTAINERZ_GAMING_MOUSE` and
`CONTAINERZ_TRACK_GAME_EXIT` variables remain compatible. Set agent port and bind
address explicitly for LAN tests; no authentication is supplied by direct
streaming. Use the [browser viewer](../../../web-stream-client/README.md).

Development input/audio test applications are retained for runtime diagnosis.
