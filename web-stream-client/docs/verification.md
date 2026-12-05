# Verification

## Automated checks

- Offline clean install using the workspace lockfile succeeded.
- `npm run format:check`, `npm run lint`, and `npm test` passed. Tests cover 16 files with 118 cases, including migrated protocol/input/storage coverage and new lifecycle, late-offer cancellation, idempotent teardown, playback replacement, input cleanup, frame observation, stopped polling, legacy adapter authorization, and telemetry opt-in cases.
- `npm run build` generated headless ESM/declarations and the production UI. `npm run build -- --base /viewer/` also passed and emitted assets beneath `/viewer/`.
- The headless import test runs in a fresh Node process whose browser-global getters throw. Package imports and initial client creation/disposal succeed without accessing them. The headless package has no runtime dependencies or UI imports.

## Live container and browser checks

Used the existing `containerz/openarena:dev` image with NVIDIA GPU access in an isolated test container. Tested the migrated viewer in headless Chrome.

- Received 1280×720 video with decoded frames and an audio track; unmute succeeded. Audible quality was not assessed.
- Sent keyboard, absolute pointer movement, buttons, wheel, and input-release messages. The leave shortcut returned focus to the toolbar.
- Applied a live 30 fps change with HTTP 200; the response and browser statistics both confirmed 30 fps. Advanced encoding/decoding statistics and frame-pacing readouts rendered.
- Entered fullscreen and exited with `Ctrl+Alt+Home`. Escape can intentionally be forwarded through Keyboard Lock.
- Disconnected and reconnected; a closed peer was confirmed. An unreachable agent showed the connection error and allowed recovery.
- Inspected screenshots at 1440×900 and 390×844; the narrow layout had no horizontal overflow. No page errors occurred in the completed checks.

The temporary container and Vite server were removed/stopped after testing; unrelated services were left running. Predecessor source repositories were unchanged.

## Advisories and limits

- The preserved Button and Badge primitives retain two Fast Refresh lint warnings for variant exports. Lint reports no errors.
- Vite retains its advisory for the approximately 520 kB JavaScript chunk. Bundle splitting is outside this extraction.
- Axe reported two existing viewer-layout findings: missing main landmark and missing level-one heading. The migrated full viewer preserves the predecessor's structure and appearance.
- After repeated test runs, the existing container's PipeWire capture reported exhausted buffers and a later stream did not start. Restarting only the temporary container restored streaming, after which the expanded live check passed. No agent/container implementation was changed.
- Additional authenticated TURN and browser checks are recorded below. Physical touch devices and audible audio quality still require manual checks.

## Authenticated TURN checks

Ran the real predecessor session API and runner with a separate temporary SQLite database, three test accounts, runner identity, internal Docker network, coturn relay, and OpenArena container. Served the migrated production build under `/viewer/`; existing services, accounts, secrets, and predecessor source files were not changed.

- Signed-out access returned HTTP 401. A second account received HTTP 404 for the owner's stream credentials and status. A player could not access the admin session endpoint; the test admin could. Incorrect sign-in and untrusted-origin requests were rejected. The session cookie was HttpOnly.
- The session API issued temporary TURN credentials with a 600-second lifetime. Chrome selected relay candidates on both ends and received decoded video and audio through coturn.
- Substituting an incorrect first TURN password triggered exactly one fresh credential request, after which streaming succeeded. Separate real coturn probes rejected an incorrect password and correctly signed expired credentials with HTTP-style TURN error 401 and no relay candidates.
- Keyboard, pointer movement, buttons, wheel, and release messages worked through the authenticated stream. A live frame-rate update returned HTTP 200 with 30 fps settings. Normal disconnect returned HTTP 204 and closed the peer; reconnect succeeded.
- Signing out while streaming ended the viewer and closed its peer through the existing availability check. The final authenticated DELETE returned HTTP 401 after logout, as expected.
- In a touch-capable emulated Chrome viewport at 390×844, tapping the stream produced normalized pointer movement and matching mouse down/up messages. The streamer agent reported native touch unsupported, so this verified the existing mouse fallback. No horizontal overflow occurred. This does not substitute for testing physical touch hardware.
- The completed Chrome run had no page errors.

## Firefox checks

Firefox 157 in the Playwright image initially offered VP8/VP9/AV1 but no H.264, so the existing H.264-only agent rejected its offer. A codec probe confirmed this browser-runtime limitation. Copied only an existing OpenH264 2.6.0 binary and manifest into a temporary test profile and enabled it there; no installed browser profile was modified.

With that codec available, the production viewer passed:

- Authenticated signaling, relay-only policy, and selected relay candidates at both ends.
- Decoded video and received audio; unmute succeeded.
- Keyboard, pointer movement, buttons, wheel, and release messages.
- A live bitrate update to 4000 kbps through the real session API and agent.
- A 390×844 layout without horizontal overflow.
- Stopping the game through the API transitioned the viewer to “Game stream ended” and closed its peer.

The completed run had no page errors. These checks required no application code changes. Physical touch hardware, audible audio quality, and Safari/WebKit remain unverified.

## Follow-up cleanup

Stopped the temporary API and runner, removed the test game/save volume and TURN container/network, and deleted test credentials, database, and browser profile. Existing services and Docker networks were preserved.

## Configuration A protocol checks (2026-12-05)

The updated client passes production/type builds, formatting, lint, and all 17
workspace test files. The two existing Fast Refresh warnings and bundle-size
advisory remain. Twelve new direct-protocol cases cover capability preflight,
partial results, setup cancellation, SSE replay and terminal races, independent
status checks during PATCH, status timeouts, missing records, and recovery
without extending the eight-second deadline. Import checks also forbid access to
`EventSource` during package import. Existing game-adapter tests still pass.

The paired native GNOME/NVENC run decoded video and received Opus packets, applied
live settings and encoder switches, displayed replacement in the React UI, and
closed on `agentShutdown`. A temporary PipeWire source verified the headless
`captureFailed` state when capture disappeared. Agent checks and remaining
platform limits are recorded in [agent verification](../../streamer-agent/docs/verification.md#configuration-a-protocol-verification).

## Kumori API naming cleanup (2026-12-05)

Renamed the public connection/capability types and direct connector helpers to
`StreamerAgent…` terminology, updated imports throughout the UI and game adapter,
and moved the connection module and viewer hook to matching file names.
All 17 test files, builds, lint, and formatting pass. The paired browser check
used the renamed executable/default config and confirmed decoded video, live
settings, session replacement, and teardown through the renamed client API.
