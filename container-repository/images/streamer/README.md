# Streaming runtime

Build the base and display images first. From the repository root:

```sh
docker build --build-context streamer=./streamer-agent \
  --build-context virtual-gamepad=./virtual-gamepad \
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

## Optional virtual controller

The image includes `virtual-gamepad`, its native backend, and the
`io.kumori.virtual-gamepad=1` capability label. Controller support is disabled
by default. Builds fail if the inherited entrypoint lacks the controller supervisor hook;
rebuild base and display before streamer. The native build fetches a pinned
libvirtualhid revision from GitHub.
The tester remains in the separate gamepad-tools image.

Set `KUMORI_VIRTUAL_GAMEPAD=1` to enable the root supervisor before the normal
entrypoint drops privileges. Provision both `/dev/uinput` and `/dev/uhid` under
`/dev/kumori-gamepad/`, allow input and the host's dynamically assigned hidraw
character-device major in Docker's device policy, and use `no-new-privileges`.
Keep the workload's private `/dev`; do not bind the host's `/dev/input` or `/dev`.
The [isolated fixture](../gamepad-tools/README.md#hot-swap-in-isolated-workloads)
shows the required Docker arguments. Node-agent provisioning is a separate step.

The supervisor protects device-creation handles from the game user, publishes
only this controller's nodes, and waits for the controller API before starting
the application. `VIRTUAL_GAMEPAD_PROFILE` defaults to `xbox360`; `dualsense` and
`none` are also supported. `none` starts without an attached controller.
`VIRTUAL_GAMEPAD_PORT` defaults to 8081; the supervisor exports the matching
`KUMORI_GAMEPAD_PORT` to the streamer. SDL scans the private device nodes without
udev. The unauthenticated loopback API is accessible to processes in this
workload; do not publish its port.

Application exits retain their status. Unexpected controller exits fail the
container. Shutdown signals the application launcher and waits for its ordered cleanup,
then sweeps remaining group members before stopping the controller; Docker's stop timeout remains the outer bound.
Existing containers need recreation to receive these changes. Refreshing an
image with `Dockerfile.refresh` copies the updated entrypoint and controller
runtime along with the streamer.

Run the offline lifecycle checks with:

```sh
bash container-repository/images/streamer/test-supervision.sh
```

Use the gamepad-tools profile and hot-swap smoke tests for real device and SDL
acceptance after rebuilding the base, display, streamer, and fixture images.

## SDL trigger initialization

The runtime builds SDL 3.4.2 from the pinned Ubuntu source package with
`patches/sdl-mapped-trigger-baseline.patch`. SDL already knows the mapped triggers’ released
endpoints, but its generic initial-axis heuristic can mistake a
first press near half travel for a new neutral value. The patch marks those
mapped trigger baselines as established so the first moderate press is delivered without
requiring a full excursion. It does not synthesize controller input or change
neutral or analog values. Both fresh and refreshed images include this SDL
library under `/opt/kumori-sdl/lib`; games bundling their own SDL need their own
library update. The hot-swap fixture checks first presses at 40% and 60% travel.

The source build uses Ubuntu’s architecture build dependencies and checks that
PipeWire/PulseAudio audio, X11/Wayland video and HIDAPI support remain enabled.
The runtime package contains one stripped library and its SONAME symlink.
The trigger patch applies to SDL’s mapped Gamepad API; raw Joystick API clients
retain SDL’s original axis initialization behavior.
