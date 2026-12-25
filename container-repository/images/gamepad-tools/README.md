# Controller test container

This image packages [`virtual-gamepad`](../../../virtual-gamepad/README.md) and [`gamepad-tester`](../../../gamepad-tester/README.md) on top of the existing Kumori streamer runtime. First rebuild the base, display, and [streaming runtime](../streamer/README.md) from this checkout; the fixture inherits its controller service and supervisor. Then build and run the two-profile smoke test from the repository root.

```sh
docker build -t kumori/gamepad-tools:dev \
  -f container-repository/images/gamepad-tools/Dockerfile .
python3 container-repository/images/gamepad-tools/smoke.py \
  --graphics-device /dev/dri/renderD128 --graphics-device /dev/dri/card0
```

The host needs `/dev/uinput` for Xbox 360 and `/dev/uhid` for DualSense. The smoke test starts one short-lived service container with the requested device creation node and one Gamescope container with access to the generated controller. SDL reads the Xbox event node and uses the DualSense's matching `hidraw` node for its native mapping. Both containers use Docker's `none` network. Supply the matching primary and render nodes for the host GPU to Gamescope via `--graphics-device`. Use `--profile xbox360` or `--profile dualsense` to run a single profile.

To drive a running service container manually, send a [state update](../../../virtual-gamepad/README.md#local-http-api) from a local file.

```sh
docker exec -i "$controller_container" curl -fsS -X PUT \
  -H 'Content-Type: application/json' --data-binary @- \
  http://127.0.0.1:8081/state < state.json
```

Read the tester's `--log-events` output through `docker logs`. The harness compares those SDL observations with the submitted state and verifies return to neutral both on explicit reset and after a hold expires.

## Hot swap in isolated workloads

Run the hot-swap fixture with the same graphics options:

```sh
python3 container-repository/images/gamepad-tools/smoke.py --hot-swap \
  --graphics-device /dev/dri/renderD128 --graphics-device /dev/dri/card0
```

The fixture starts two Gamescope workloads, each with its own loopback API and private `/dev`. It starts with no controller, drives two Xbox controllers independently, switches both to DualSense and checks their gyro readings, then removes and reattaches a controller while the other workload keeps receiving its own input.

The `start-gamepad-workload` launcher runs one controller service as root and the game as the unprivileged player. Pass `/dev/uinput` and `/dev/uhid` into `/dev/kumori-gamepad/` as shown in `smoke.py`, and allow the Linux input and hidraw major numbers in the container device policy. That lets the service create only the active controller's nodes in the workload's private `/dev`. Keep the workload unprivileged, use `no-new-privileges`, and leave the host's `/dev` and `/dev/input` unmounted. The launcher exits with the service or workload so Docker cleans up its private nodes.

Set `VIRTUAL_GAMEPAD_PROFILE` to choose the initial profile. It defaults to `none`. The [HTTP API](../../../virtual-gamepad/README.md#local-http-api) can switch the profile at runtime. This launcher is part of the standalone fixture.

## Open the browser controller

On the Docker host, start the virtual gamepad with host networking so its loopback listener is reachable by the browser.

```sh
docker run --rm --network host --cap-drop=ALL \
  --device /dev/uinput:/dev/uinput:rw --device /dev/uhid:/dev/uhid:rw \
  --entrypoint virtual-gamepad \
  kumori/gamepad-tools:dev xbox360
```

Open [the controller page](http://127.0.0.1:8081/) in a browser on that host. For a browser on a different device, forward the loopback service through an authenticated HTTPS proxy. The controller page and state API share the same origin.

## Standalone stream controller

The launcher exports `KUMORI_GAMEPAD_PORT` so the streamer agent can forward its WebRTC gamepad input to this workload's controller service. Select an attached startup profile, for example `VIRTUAL_GAMEPAD_PROFILE=xbox360`, before opening the standalone viewer. The viewer's **Touch controller** menu offers Auto/Show/Hide and **Customize layout**. See the [controller contract](../../../web-stream-client/headless/docs/controller.md) for host integration and the [input protocol](../../../docs/configurations/A/protocol.md) for lease and reconnect behavior.
