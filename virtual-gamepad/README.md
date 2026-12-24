# Virtual gamepad

Creates one OS-visible Xbox 360 or DualSense controller for the Kumori game container test fixture. The Rust service uses libvirtualhid for device creation and input reports. Start with `virtual-gamepad xbox360`, `virtual-gamepad dualsense`, or `virtual-gamepad none`. The startup default is Xbox 360.

## Browser controls

Open the root URL of the running service, normally `http://127.0.0.1:8081/`. The [container instructions](../container-repository/images/gamepad-tools/README.md#open-the-browser-controller) show how to reach that loopback URL when the service runs in Docker.

- **Touch** supports simultaneous presses. Drag a stick from its center or move across the trigger sliders at the outer edges. L3 and R3 are stick clicks.
- **Bluetooth** uses the first controller with a standard browser mapping. Pair it in the device's Bluetooth settings, select Bluetooth on the page, then press a button on the controller.

Use the fullscreen button where the browser supports it. The controls reflow in portrait and landscape. Open **Settings** to change input mode, switch the **Controller** profile the game sees, or reset inputs. The input method stays selected. Release a paired controller’s held inputs after a switch to resume Bluetooth input. A game must support device hotplug to pick up the replacement while running.

Select **PlayStation DualSense** to show the gyro controls in **Settings**. Use the X/Y/Z sliders for test rates or tap **Start phone motion** and allow motion access on a trusted HTTPS page. Tap **Done** to close Settings and keep the controller page visible while moving the phone. When data stops arriving, the page zeros the gyro. Browsers and operating systems can reserve the physical Guide or PS button.

Use **Reset** to release all inputs. The page also releases input on focus loss or when changing modes. The page sends live input over a same-origin WebSocket, including resets. It uses HTTP to read and switch profiles. Scripted clients can also send input and inspect state over HTTP. It renews active states with a one-second lease so input expires if the page loses its API connection. Use one input source at a time when sharing the device with API scripts.

## Local HTTP API

The service listens on `127.0.0.1:8081` in its container. `VIRTUAL_GAMEPAD_PORT` changes the port. The [container fixture](../container-repository/images/gamepad-tools/README.md) drives it with `docker exec`.

| Method | Path | Result |
| --- | --- | --- |
| `GET` | `/device` | The current `profile`, attachment `generation`, and Linux device `paths` |
| `PUT` | `/device` | Select `{"profile":"xbox360"}`, `{"profile":"dualsense"}`, or `{"profile":"none"}` and return the new device info |
| `GET` | `/state` | The most recent controller state |
| `PUT` | `/state` | Replace the full state and return `204` |
| `DELETE` | `/state` | Center both sticks, release both triggers and all buttons, and return `204` |
| `GET` | `/input` | Upgrade to an ordered, same-origin WebSocket for input |

Send the current generation as a quoted `If-Match` header on every write, such as `If-Match: "2"`. Existing callers may omit it on the initial generation. A stale generation returns `412`. Selecting the current profile preserves its inputs and generation. Changing profiles clears held inputs and leases, and the replacement starts neutral. Selecting `none` returns an empty `paths` list, and `/state` returns `503` while no controller is attached.

For `/input`, send a text message with `generation`, `state`, and optional `hold_ms`. Use `"state": null` to release all input. A successful message needs no acknowledgement. Rejections return a text message with `error` and the message’s `generation` when available. Switch profiles through `PUT /device`, then send the returned generation on the same socket. Reverse proxies need to forward WebSocket upgrades and preserve the page’s `Host` and `Origin` headers.

Each stick is `[x, y]` with values from −1 to 1. Positive X points right and positive Y points down. Triggers range from 0 to 1. Valid button names are `south`, `east`, `west`, `north`, `dpad_up`, `dpad_down`, `dpad_left`, `dpad_right`, `left_bumper`, `right_bumper`, `left_stick`, `right_stick`, `back`, `start`, and `guide`. The last three represent Back/Start/Xbox on the 360, View/Menu/Xbox on newer Xbox controllers, and Create/Options/PS on DualSense. `south` is A on Xbox and Cross on DualSense. Stick buttons represent clicks.

```json
{
  "hold_ms": 1500,
  "state": {
    "buttons": ["south", "dpad_up"],
    "left_stick": [0.5, -0.75],
    "right_stick": [0, 0],
    "left_trigger": 0.25,
    "right_trigger": 0.75,
    "gyroscope": [120, -230, 47]
  }
}
```

`hold_ms` defaults to 5,000 and accepts 1 through 30,000. The device returns to neutral at the deadline unless a new state replaces it. Invalid states, including opposing directions on one D-pad axis, return `422`. If writing input to the device fails, the service releases the device. Read `/device` and reselect a profile to recover.

For DualSense, `gyroscope` optionally supplies angular velocity about the controller's X, Y, and Z sensor axes in degrees per second, with each component from −1600 to 1600. The example includes gyro data and requires DualSense. Omit the field or send `[0, 0, 0]` to report no rotation. The same hold, reset, and disconnect behavior applies to gyro samples. The browser sends phone motion through the device motion API. A paired controller’s gyro is outside the standard browser Gamepad mapping.
