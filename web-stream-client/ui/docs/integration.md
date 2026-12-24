# Integration

## Direct agent

Serve the viewer over HTTP for existing HTTP agents. A manually entered address defaults to port 8080. `localAgent` accepts only loopback launch addresses; `agentPort` targets the viewer's hostname. Viewer preferences use the embedded viewer keys; older standalone preference keys are ignored. Recent-device records retain their storage key.

Keyboard input is captured only while the stage has focus. `Ctrl+Alt+Home` returns focus to the toolbar. Native input dispatch, coordinate conversion, and pointer throttling are provided by the headless package.

## Legacy game service

Build with `npm run build -- --base /viewer/` from the workspace root. Configure the existing service to serve `ui/dist/` at `/viewer/`. Full-viewer launches remain `/viewer/?instance=<UUID>`; no `/viewer/play/` build is provided.

The UI's game adapter requests temporary TURN credentials and offers under the current account's same-origin `/api/games/instances/<id>/stream/` path. It retains relay-only ICE, the existing fresh-credential retry, ended-session detection, and telemetry opt-in. Credentials are not persisted in browser storage. No backend or deployment changes are made by this migration.

## Shared React viewer

Import `StreamViewer` and `useStreamerAgentViewer` from `@kumori/web-stream-ui`, and import `@kumori/web-stream-ui/styles.css` into the host Tailwind stylesheet. The source export is compiled by the consuming Vite application; React and the shared Kumori UI must resolve to single instances.

`StreamViewer` fills its container. Supply `state` from the headless client, a `title`, and explicit `mode="simple"` or `mode="full"`. Simple mode uses quality presets, gaming mouse with relative fallback, trackpad touch, and 125 Hz input. Full mode exposes desktop input settings and Send shortcut controls. Both modes use the embedded viewer's settings defaults and preference keys, with no migration from older standalone keys.

The host owns authentication, connection creation, launch readiness, reconnect policy, and navigation. Supply `onReconnect`, `onDisconnect`, and `onClose`; Close stream disconnects the viewer before notifying the host to close it. `canReconnectSession` gates retry, while `closeLabel` and `connectionNotice` customize host navigation and explanatory text. Disconnecting a viewer does not stop a workload.

Front desk supplies its authenticated workload connector and observes workload/account lifecycle. The standalone application supplies direct or legacy game connections and owns recent devices and thumbnail capture through the optional `videoRef`. Device history is never maintained by the shared viewer.

## Touch controller

Both viewer modes include Auto/Show/Hide and layout customization when the agent supports gamepad input. Supply host-owned layout and visibility preferences through the [controller integration contract](../../headless/docs/controller.md#host-integration). The standalone application uses local storage; Front Desk uses its authenticated account-preferences API for layouts and browser-local visibility.

## Blurred surfaces

The exported viewer stylesheet provides the `viewer-glass` CSS primitive. Apply it to a surface and set local variables to customize its background; the surface owns its border, radius, shadow, layout, and content.

```html
<section class="viewer-glass custom-viewer-panel">...</section>
```

```css
.custom-viewer-panel {
  --viewer-glass-alpha: 0.72;
  --viewer-glass-blur: 20px;
  border-radius: 12px;
}
```

| Variable                    | Default    | Purpose                                                                                   |
| --------------------------- | ---------- | ----------------------------------------------------------------------------------------- |
| `--viewer-glass-tint`       | `18 20 22` | Space-separated RGB channels                                                              |
| `--viewer-glass-alpha`      | `0.54`     | Background opacity, from 0 to 1                                                           |
| `--viewer-glass-blur`       | `18px`     | Backdrop blur radius                                                                      |
| `--viewer-glass-background` | Unset      | Optional complete background, such as a trigger's pressure gradient; overrides tint/alpha |

Each `viewer-glass` surface resets these variables so nested surfaces do not inherit a parent's tint or gradient. Define custom classes after importing the viewer stylesheet, or set variables on the element. Adjust background alpha rather than element opacity to preserve blur strength. Existing toolbar, statistics, popovers, hints, state overlays, and controller surfaces share this primitive while retaining their own visual variants.

On touch devices in landscape (up to 600px high), stream controls use a two-column overlay with a fixed header. Simple mode exposes Controller, Video quality, Audio, and Statistics; full mode also exposes Input and Shortcuts. Opening settings releases captured input and hides the controller without stopping the game. Portrait retains the toolbar. Mobile statistics appear as a horizontally scrollable bottom strip; tap a value for its explanation.

Controls start hidden in both toolbar and landscape overlay layouts; use Show stream controls to reveal them. Landscape settings reserve bottom space only while mobile statistics are enabled.
