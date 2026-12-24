# Virtual gamepad

Creates one OS-visible Xbox 360 or DualSense controller for the Kumori game container test fixture. The Rust service uses libvirtualhid for device creation and input reports. Select the profile at startup with `virtual-gamepad xbox360` or `virtual-gamepad dualsense`.

## Browser controls

Open the root URL of the running service, normally `http://127.0.0.1:8081/`. The [container instructions](../container-repository/images/gamepad-tools/README.md#open-the-browser-controller) show how to reach that loopback URL when the service runs in Docker.

- **Touch** lets you hold several controls at once. Drag a stick from its center or move across a trigger to change its pressure. L3 and R3 are stick clicks.
- **Bluetooth** uses the first controller with a standard browser mapping. Pair it in the device's Bluetooth settings, select Bluetooth on the page, then press a button on the controller.

Use **Reset** to release all inputs. The page also releases input on focus loss or when changing modes. It renews active states with a one-second lease so input expires if the page loses its API connection. Use one input source at a time when sharing the device with API scripts.

## Local HTTP API

The service listens on `127.0.0.1:8081` in its container. `VIRTUAL_GAMEPAD_PORT` changes the port. The [container fixture](../container-repository/images/gamepad-tools/README.md) drives it with `docker exec`.

| Method | Path | Result |
| --- | --- | --- |
| `GET` | `/device` | The selected `profile` and `paths` for its Linux devices |
| `GET` | `/state` | The most recent controller state |
| `PUT` | `/state` | Replace the full state and return `204` |
| `DELETE` | `/state` | Center both sticks, release both triggers and all buttons, and return `204` |

Each stick is `[x, y]` with values from −1 to 1. Positive X points right and positive Y points down. Triggers range from 0 to 1. Valid button names are `south`, `east`, `west`, `north`, `dpad_up`, `dpad_down`, `dpad_left`, `dpad_right`, `left_bumper`, `right_bumper`, `left_stick`, and `right_stick`. `south` is A on Xbox and Cross on DualSense. Stick buttons represent clicks.

```json
{
  "hold_ms": 1500,
  "state": {
    "buttons": ["south", "dpad_up"],
    "left_stick": [0.5, -0.75],
    "right_stick": [0, 0],
    "left_trigger": 0.25,
    "right_trigger": 0.75
  }
}
```

`hold_ms` defaults to 5,000 and accepts 1 through 30,000. The device returns to neutral at the deadline unless a new state replaces it. Invalid states, including opposing directions on one D-pad axis, return `422`. If writing input to the device fails, the service releases the OS device and reports `503` until restarted.
