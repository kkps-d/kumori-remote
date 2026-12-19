# Public single-instance deployment

Build the Go service and both web packages with the pinned tools described in the
[module guide](../README.md). Copy the service binary, built UI and private JSON
configuration into `/opt/kumori-remote/public`. Install `front-desk.service` in
`/etc/systemd/system`, then reload systemd and enable the service. Set the private
configuration's `ui_directory` to the deployed UI, `listen` to `127.0.0.1:8080`,
and `public_origin` to the exact HTTPS origin. Configure the existing coturn
secret and IPv4 UDP address as described in the module guide.

Adapt the Caddy example to the existing TLS deployment. Forward every route to
Go, preserving cookies, Origin, CSRF headers, raw SDP bodies and Location headers.
Caddy handles WSS upgrades; immediate flushing keeps SSE timely. Allow at least
120 seconds for upstream response headers so the viewer's 90-second readiness
retry window is not cut short. Preserve the application's media CSP. Do not add
proxy authentication redirects or buffering to signaling endpoints.

Before migration, stop the old node and front desk, back up the entire private
state/config directories and player volumes, and preserve the authority token.
Copy a coherent SQLite database after shutdown or using SQLite's backup API.
Preserve the front-desk service ID, enrolled state ID and account player IDs.
Never run the source and destination authority services simultaneously. Stop games
through lifecycle Stop before cutover; require explicit relaunch afterward.
Configure the node's outbound management WSS URL with the existing enrollment.
The node socket and direct workload listeners remain private to the compute host.

Validate authenticated catalog/workloads and authority synchronization before
launching a disposable acceptance workload. Check actual media, selected relay
ICE candidates, input and saved settings. Catalog availability alone does not
prove that a runtime contains the matching agent. Record remaining runtime and
external-client acceptance gaps in STATUS.json.

For rollback, stop the new front desk and node first. Restore the matching old
binaries, private configs and coherent state backups together, restore prior proxy
routing, then restart the old services. Retain player data and original runtime
tags. A database migrated by a newer binary must not be opened by an older one.
Machine-specific paths, evidence and exact rollback commands belong in ignored
operator notes beside the deployment backup.

For a compatible existing game runtime, preserve a rollback tag and refresh only
its agent and launcher after building the matching `kumori/streamer:dev` image:

```sh
docker tag kumori/game:dev kumori/game:before-update
docker build -f container-repository/images/streamer/Dockerfile.refresh \
  --build-arg RUNTIME_IMAGE=kumori/game:before-update \
  -t kumori/game:dev .
```

Run from the checkout root. This preserves installed runtime libraries, game
launchers and display layers. It requires the old runtime to have compatible
streamer dependencies and configuration; verify actual media before offering
playback. Use the normal game Dockerfile when those dependencies change.
