# Touch controller

Controller input belongs to `@kumori/web-stream-client`; the React overlay and editor belong to `@kumori/web-stream-ui`. Hosts own persistence and session authorization. The controller supports one gamepad with Xbox or PlayStation labels, two sticks, analog triggers, and simultaneous pointers. Physical gamepad polling, custom action bindings, and multiple controllers are outside this version.

## Headless bindings

Mark each DOM control with `data-controller-control` using a `GamepadControl` ID. Buttons use the canonical [virtual-gamepad button names](../../../virtual-gamepad/README.md#local-http-api); `left_axis` and `right_axis` are floating-origin stick surfaces with an 8% radial dead zone, and `left_trigger` and `right_trigger` support `triggerMode: "analog"` (default, starting at zero on touch and increasing with downward Y-only drag from that initial contact) or `"digital"` (full press on touch). `triggerTravelPx` sets the CSS-pixel distance to full analog depression (default 120); horizontal movement has no effect and dragging outside the trigger remains captured. Apply `touch-action: none` to controls and keep their surface outside keyboard/mouse stage listeners.

```ts
import { attachControllerInput, createControllerSender } from "@kumori/web-stream-client"

const sender = createControllerSender(connection.input)
const binding = attachControllerInput({ surface, onState: sender.update, triggerTravelPx: 120 })
// On unmount or mode change:
binding.dispose()
sender.dispose()
```

`attachControllerInput` can instead send state to any transport callback. It uses pointer capture, immediate press/release edges, and one animation frame for continuous motion. It resets on blur, pagehide, hidden documents, cancellation, or disposal. Opposing D-pad directions cancel each other. Optional visual feedback uses `data-pressed`, `--stick-x`, `--stick-y`, and `--pressure` on controls. Space/Enter operate focused buttons and triggers. With `haptics: true`, newly pressed buttons trigger a short `navigator.vibrate` pulse when supported. With `gyro: true`, bindings include phone angular velocity adjusted for `screen.orientation.angle` as optional `gyroscope: [alpha, beta, gamma]` in degrees per second, clamped to ±1600. Motion resets after 250 ms without samples and on blur/hide/disposal. Enable only for DualSense after requesting browser motion permission from a user gesture; HTTPS is required. The viewer keeps this choice session-local and disables it on profile changes.

For continuous button clusters, mark a square parent with both `data-controller-control="dpad_group"` (or `face_group`) and the matching `data-controller-group` attribute. Render its enabled child buttons with their usual canonical control IDs; omitted children cannot be pressed. The group owns pointer capture, allowing a finger to slide between buttons and leave/re-enter without lifting. D-pad sectors provide eight directions with a neutral center. Face buttons use overlapping contact regions with a neutral center dead zone: edges press one button and midpoints between buttons press adjacent buttons; multiple fingers can hold any combination, including opposite face buttons. Each pointer releases independently. `controllerGroupButtons` exposes the same normalized hit testing for custom renderers. Render the up/north, right/east, down/south, and left/west button centers at `(0.5, 0.16)`, `(0.84, 0.5)`, `(0.5, 0.84)`, and `(0.16, 0.5)` within the square, with button diameters of `0.32` of its width. Space/Enter still operate individual child buttons.

`receiveControllerProfile(channel)` observes the workload's actual controller and provides `getSnapshot`, `subscribe`, `select("xbox360" | "dualsense")`, `refresh`, and `dispose`. `StreamerAgentConnection.controller` supplies this client on normal connections. Selection returns a promise and pauses all `createControllerSender` instances on that channel until the agent acknowledges the actual profile and generation. Failed requests retain a confirmed device or disable input; a timeout keeps input paused until `refresh()` confirms it. The profile is workload state, not a saved layout or browser preference. Older agents do not advertise profile state, so their profile selector remains disabled.

The sender limits continuous motion to 125 Hz by default, preserves button and trigger edges, renews held state every 250 ms, and resets on disposal. `createInputSender(channel).releaseAll()` also clears controller senders on that channel. Dispose bindings before closing or replacing a connection; never reuse held state after reconnect. Excessive channel buffering closes the channel instead of accumulating stale motion.

## Layout document, version 2

Use `defaultControllerLayout()` for defaults and `parseControllerLayout(unknown)` at persistence boundaries. Parsing returns a detached valid document or `null`; version 1 documents migrate to version 2 in memory, retaining individual placements and enabling grouped controls by default. Defaults enable groups. An explicit save persists the new version; unsupported versions are never automatically rewritten.

| Field                          | Contract                                                                                                                |
| ------------------------------ | ----------------------------------------------------------------------------------------------------------------------- |
| `version`                      | Exactly `2`                                                                                                             |
| `grid`                         | `{ enabled: boolean, size: number }`; spacing from `8` to `64` CSS pixels                                               |
| `triggerMode`                  | `"analog"` (default) or `"digital"`; optional on persisted v2 documents                                                 |
| `triggerTravelPx`              | Downward distance to full analog trigger depression, `24` to `400` CSS pixels                                           |
| `opacity`                      | Number from `0.25` to `1`                                                                                               |
| `portrait`, `landscape`        | Each contains every `GAMEPAD_CONTROLS` ID exactly once                                                                  |
| Placement `anchor`             | `left` or `right` horizontal edge                                                                                       |
| Placement `x`, `y`             | Fractions from `0` to `1`; X measured from the anchor, Y from the bottom                                                |
| Placement `offsetX`, `offsetY` | CSS pixel offsets from `-200` to `200`, positive right/down; preserve compact default button clusters on larger screens |
| Placement `size`               | Preferred CSS pixels from `44` to `140`; `dpad_group` and `face_group` use `140` to `240`                               |
| Placement `hidden`             | Boolean                                                                                                                 |

All fields are required; unknown fields and control IDs are rejected. `controllerControlRect` resolves a placement inside the usable area without modifying the document. The shared overlay uses the full viewer area without reserving toolbar space or edge gutters, selects orientation from that area, and keeps controls inside its bounds. Dragging replaces the selected control's pixel offsets with a normalized placement. With grid snapping enabled, dragging aligns control/group centers to the visible grid intersections inside the usable area. Grid settings and trigger travel apply across both orientations. Enabling a group replaces its independently positioned member buttons; disable the group to restore independent positioning. Individual member visibility still applies inside groups, while group placement and size determine their geometry. Resize and rotation never write preferences.

## Host integration

Supply `controllerLayout`, `onControllerLayoutChange`, `controllerVisibility`, and `onControllerVisibilityChange` to `StreamViewer`. The layout callback may return a promise: Done waits for it, and failures retain the draft for retry. Cancel discards the draft. Reset this layout restores only the currently displayed orientation. Collapse the editor to reach controls behind it. Editing pauses stream input.

`controllerLayoutLoading` gates the overlay during account preference loading. `controllerLayoutError` displays a load failure in the controller menu. A host may use defaults for the current session when loading fails; it must not automatically overwrite the saved document. Without host callbacks the viewer retains only temporary in-memory settings.

Visibility is `auto`, `show`, or `hide`. Auto shows the overlay when the primary pointer is coarse and cannot hover; window width and user-agent strings are not device detection. The overlay also requires an active connection and `gamepadSupported: true`. The Controller section switches the actual virtual device between Xbox 360 and DualSense; PlayStation updates face symbols and shoulder/menu labels while keeping canonical control IDs and the layout document unchanged. Some games need a restart to recognize a replacement device. A physical controller does not change visibility. The menu remains available in both simple and full viewer modes. Opening menus, editing, hiding, rotation, and disconnect release held controller input.

The standalone host retains the storage key `kumori.controller.layout.v1` for migration compatibility, storing version 2 documents after saving. Both hosts keep the per-browser visibility override under `kumori.controller.visibility.v1`, defaulting to Auto. The exported `useLocalControllerVisibility` is an optional host adapter.

Front Desk loads `GET /api/v1/preferences/controller`, returning `{ "layout": null }` or a saved layout. Authenticated, CSRF-protected `PUT` accepts `{ "layout": <document> }` and returns `204`. The account API accepts versions 1 and 2 and stores the validated document unchanged, with a 16 KiB document limit; saving replaces that account's layout. Layouts never enter Front Desk local storage. See the [stream protocol](../../../docs/configurations/A/protocol.md) for transport and backend availability.

For phone motion testing, serve the standalone viewer and signaling endpoint over trusted HTTPS. Same-host `agentPort` launch links preserve the viewer’s HTTPS scheme. For a private certificate authority, install and trust its public certificate on the phone before opening the viewer; a certificate-warning bypass is not a substitute for trust. Select PlayStation, enable Gyro, and grant motion permission.

## Pair a phone with a viewer

In the viewing device's **Touch controller** menu, choose **Pair phone controller** and create a link. Scan the QR code or open the link on your phone, then choose **Connect controller**. Use **Disconnect** on the phone or **Manage phone controller** in the viewer to return gamepad control. An unused link expires after two minutes. Create a new link to reconnect.

The companion uses a separate, ordered WebRTC data channel with no audio or video tracks. It controls the same virtual gamepad as the viewer overlay and takes exclusive ownership while connected. The agent clears held and queued inputs at handoff. The device releases held inputs within its one-second lease if updates stop. Closing or replacing the viewer also ends the companion.

- **Config A** serves the phone page from the standalone viewer. The phone needs HTTP signaling and direct WebRTC connectivity to the agent over the trusted LAN or VPN. For loopback viewer or agent URLs, enter the viewing computer's LAN or VPN hostname in the pairing dialog. The gamepad service must be running locally and connected through the agent's `KUMORI_GAMEPAD_PORT`. The phone stores its layout locally.
- **Config B** serves the phone page through Front Desk and uses relay-only WebRTC. Front Desk authorizes the pairing against the viewing login and starts the phone with the account's saved layout. Layout edits on the phone last for that connection.

Pairing is offered when the active agent advertises `controllerCompanion` and a gamepad is available. The existing Linux backend supports pairing. Phone motion requires a DualSense profile and a trusted HTTPS controller page.
