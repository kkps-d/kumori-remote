# Controller test container

This image packages [`virtual-gamepad`](../../../virtual-gamepad/README.md) and [`gamepad-tester`](../../../gamepad-tester/README.md) on top of the existing Kumori streamer runtime. Build and run the two-profile smoke test from the repository root.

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

## Open the browser controller

On the Docker host, start the virtual gamepad with host networking so its loopback listener is reachable by the browser.

```sh
docker run --rm --network host --cap-drop=ALL \
  --device /dev/uinput:/dev/uinput:rw --entrypoint virtual-gamepad \
  kumori/gamepad-tools:dev xbox360
```

Open [the controller page](http://127.0.0.1:8081/) in a browser on that host. For DualSense, use `/dev/uhid:/dev/uhid:rw` and pass `dualsense`. For a browser on a different device, forward the loopback service through an authenticated HTTPS proxy. The controller page and state API share the same origin.
