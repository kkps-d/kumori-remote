# Gamepad tester

Fullscreen SDL3 diagnostic app for the Kumori Gamescope container. It shows the first available controller's D-pad, face buttons, two sticks and their clicks, shoulder bumpers, and independent analog trigger levels. The face and shoulder labels follow the detected Xbox or DualSense layout. Press Esc to exit.

Start it through the [container fixture](../container-repository/images/gamepad-tools/README.md). Pass `--log-events` to write one JSON object per line to stdout. `ready` reports fullscreen status, `connected` identifies the SDL-detected profile and name, `state` contains the currently observed [controller state](../virtual-gamepad/README.md#local-http-api), and `disconnected` records device removal.
