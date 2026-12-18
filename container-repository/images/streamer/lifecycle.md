# Game container shutdown investigation

Closed on 2026-12-18 as a one-off observation at the user's request. No runtime
fix is planned. The original hang was real, but it did not recur in game tests.

## Observed failure

The Witcher 3 exited successfully, leaving its container running after the game
and gamescope disappeared. The game exit marker contained `0`. The remaining
chain was tini → Wine launcher → start-streamer → streamer-agent, alongside a
persistent Wine server. Docker and node-agent correctly reported running.

`start-streamer` had reached its EXIT cleanup: it sends TERM to the agent and
waits without a deadline before cleaning up gamescope. The launcher waits
upstream. A disposable stub agent that ignored TERM reproduced that unbounded
wait with both successful and failing game commands; this demonstrated the
failure path, not the real agent's trigger.

The agent's `AgentShutdown` message precedes media teardown and therefore does
not prove shutdown completed. Audio-worker joins and synchronous GStreamer state
changes are possible blocking points. The exact native blocking stack was not
captured, so the cause inside the agent remains unknown.

## Real-game results

Existing NVIDIA runtime images and isolated player data were used. Each game's
own main-menu Exit/Quit action stopped its container with status 0:

- OpenArena
- Minecraft
- Warcraft III
- HoloCure
- Cyberpunk 2077
- The Witcher 3

A further fresh Witcher container loaded a copy of an existing save, reached
Kaer Morhen gameplay, accepted movement, and exited through the pause menu and
confirmation dialog. It also stopped with status 0. Container shutdown followed
game exit by approximately 1.1–1.2 seconds in these tests. Gamescope returned 139
during cleanup, while the runtime preserved the game's successful status.

Browser audio output remained muted, although the stream negotiated audio.
These were individual runs rather than soak or repeated-session tests. The
original hung container required Docker force-kill after a 15-second grace when
the user requested it be stopped. Original saves were preserved; the gameplay
retest used a separate copied volume. Evidence remains in ignored local storage.

## If the issue recurs

Capture the agent's native thread stacks before stopping the container, and
compare gameplay, viewer-session and audio history. Viewer disconnect must stay
independent of game lifetime.

The shared mitigation would be bounded TERM → KILL cleanup with status
preservation, plus an outer workload deadline covering launcher setup and Wine
helpers. A timeout around an async task cannot cancel blocked native teardown.
Any implementation should cover clean exits, crashes, startup failures and
explicit Stop for both native and Wine games, without replacing game status
with cleanup status or deleting player volumes. Detached launchers require an
explicit game-lifetime contract; Wine server lifetime is not game lifetime.
