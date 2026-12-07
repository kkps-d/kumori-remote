# Display runtime

Build `kumori/base:dev` first, then:

```sh
docker build -t kumori/display:dev container-repository/images/display
```

The Ubuntu 26.04 gamescope source is pinned to the version expected by the
included PipeWire, cursor, fullscreen, telemetry and mouse patches. Builds require
public Ubuntu source/package mirrors and substantial build space. The runtime
starts gamescope, XWayland, PipeWire and a session bus. `DISPLAY_WIDTH`,
`DISPLAY_HEIGHT` and `DISPLAY_FPS` configure the headless display.

Actual display runs require native Linux and Vulkan-capable GPU access. Preserve
`containerz-game-audio` and the existing EIS/socket names until consumers migrate.
