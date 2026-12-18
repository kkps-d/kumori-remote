# Set up a new standalone node

Use this checklist when adding a fresh Linux amd64 machine to configuration B,
with an existing container repository. A published catalog entry is not proof
that a new node can launch it: the installation comes from repository NFS, while
the runtime image must already exist in the node's local Docker Engine.

## Prepare the host

1. Install Docker Engine with Buildx, NFS client utilities, and the GPU driver.
   The account running `node-agent` must be able to use Docker and the GPU tools.
   Follow [host preparation](../README.md#prepare-the-host) for AMD DRM devices or
   NVIDIA Container Toolkit/CDI. Select the GPU PCI address from
   `/dev/dri/by-path`; do not copy another node's PCI address.
2. Load the NFS client module if it is modular:

   ```sh
   sudo modprobe nfs
   ```

   A compute node using external storage does not need a local repository, NFS
   server, or `nfsd` module. The storage server must allow this node's address and
   expose the catalog's NFSv4.2 exports, normally on TCP 2049. HTTP catalog access
   and NFS mount access are separate prerequisites.

3. Install the Go version specified in the [node guide](../README.md), then build
   from the checkout root:

   ```sh
   mkdir -p .local/bin
   (cd node-agent && go build -o ../.local/bin/node-agent ./cmd/node-agent)
   ```

## Connect the existing repository

Create a private configuration directory and the `node.json` described in the
[node guide](../README.md#prepare-the-host). Keep its state directory and node ID
stable. Store credentials in mode-0600 files inside a mode-0700 directory, outside
tracked files.

Set `repository_url` to the existing repository's node-reachable origin and
`catalog_token_file` to its **read-only catalog token**. The repository admin
password signs into the management UI; it cannot replace this bearer token.
Obtain the token from the storage operator's `REPOSITORY_CATALOG_TOKEN_FILE`.
When switching repositories, use a separate credential file and verify it against
the destination before restarting the node. Do not forward the old repository's
token to the new server.

Check `/healthz`, then authenticate `GET /api/v1/catalog` using the token. Keep
tokens out of command arguments, logs, and tracked examples. Confirm the returned
software storage address/export can be reached from this machine.

## Prepare runtime images locally

Inspect each selected catalog entry's `container_image`. Build or import that
exact Linux amd64 image on every execution node. Neither catalog synchronization
nor Play downloads runtime images. Copying the game installation onto the node
is unnecessary when its read-only NFS export is available.

For Witcher 3, run from the checkout root in dependency order:

```sh
docker build --platform linux/amd64 -t kumori/base:dev container-repository/images/base
docker build --platform linux/amd64 -t kumori/display:dev container-repository/images/display
docker build --platform linux/amd64 --build-context streamer=./streamer-agent \
  -t kumori/streamer:dev container-repository/images/streamer
docker build --platform linux/amd64 -t kumori/witcher3:dev container-repository/images/witcher3
docker image inspect --format '{{.Os}}/{{.Architecture}} {{.Id}}' kumori/witcher3:dev
```

These builds download packages and compile Gamescope and the streaming agent.
Allow time and disk space for build layers. To reuse a prepared runtime, export
it with `docker image save` on a trusted build host, transfer the archive, then
use `docker image load` on the node and verify its tag and architecture.
See the [Witcher 3 guide](../../container-repository/images/witcher3/README.md)
for the runtime/installation compatibility requirements. Build other game images
only as needed, or use the repository's full
[image build script](../../container-repository/scripts/build-images.sh).

## Connect the front desk

For a new front desk, follow its [build, UI and bootstrap instructions](../../front-desk/README.md#run).
Install Node.js 24+ for UI builds. Create the first admin locally with a private
password file; later password changes use the authenticated admin API. Keep the
account database and bootstrap credential private.

Start the node locally, obtain its persistent `stateId` with `status --json`, and
follow [authority enrollment](../README.md#connect-to-a-front-desk). Save the
one-time authority token separately from the repository token. Configure
`upstream` with the returned front-desk identity, management WebSocket endpoint,
and private credential file, then restart the node. A same-host front desk can
use the documented literal-loopback WS endpoint. Remote connections require WSS.

The front desk accepts exactly one execution authority. Adding this machine as
another worker to an existing standalone deployment requires a different topology
or explicit migration; do not enroll a second standalone authority.

### LAN browser access on the node

The front desk requires an HTTPS `public_origin` outside literal-loopback
development. Keep its HTTP listener on loopback and put a TLS reverse proxy in
front of it. Set `public_origin` to the exact URL browsers will open, including
the port, and disable `development`. Remove `local_viewer_origin`: that temporary
option supports same-host loopback development only.

For a local Caddy proxy, replace `NODE_LAN_IP` with the node's stable LAN address:

```caddyfile
{
    auto_https disable_redirects
    admin off
}

https://NODE_LAN_IP:8443 {
    bind NODE_LAN_IP
    tls internal
    reverse_proxy 127.0.0.1:8080
}
```

Preserve Caddy's data directory, which owns its local certificate authority.
Trust its public root certificate on browser devices; never distribute its
private key. Allow the selected HTTPS port from the trusted LAN if a host firewall
is enabled. Restart the front desk after changing its origin and verify sign-in
through the HTTPS URL. An IP address change requires updating both configurations.

Local user services launched with `systemd-run --user` are transient. They are
useful for initial setup but are not installed boot services. Record the local
service names, config paths, start commands and certificate location privately;
configure durable service units separately if unattended startup is needed.

## Verify a launch

Check `node-agent --config /private/node.json status --json`: the inventory and
Docker/GPU checks should be ready, and upstream should be connected and
synchronized. Confirm the front desk shows the expected catalog. These checks
do not replace a launch: the node resolves images and probes software/player
mounts when it admits Play.

Launch through the front desk using the intended account, so the workload uses
that account's deployment player ID. After a terminal failed attempt, issue a new
Play request rather than retrying its old idempotency key. Inspect the workload's
`reason` and `diagnostic`, container status, and logs. Verify the game reaches its
menu and can save/reload before treating the node as accepted. Readiness alone
does not prove gameplay or streaming compatibility on a new GPU.

If the diagnostic says `prepared local runtime image unavailable` / `No such
image`, install the exact catalog image tag before retrying. A failure with
`createAttempted: false` occurred before creating the workload container. For
mount failures, check the storage server's export permissions, network reachability
and NFS client support; preserve existing player volumes while investigating.

During game initialization, capture may not produce frames yet. The agent keeps
no-frame encoder checks unresolved, and the current viewer automatically retries
without requiring a reconnect; see the [startup contract](../../docs/configurations/A/protocol.md#startup-and-sessions).
Inspect `/capabilities` and logs if startup exceeds the retry budget. Missing
encoder factories and explicit pipeline failures remain separate errors. Fresh
AMD Witcher 3 gameplay, separate save/reload across container recreation and
retained settings passed; menu playback alone is still insufficient acceptance.

Embedded/LAN browser playback remains a separate streaming milestone. The current
direct viewer can be used on the game host for acceptance; publishing the front
desk over HTTPS does not publish the workload's loopback signaling port or make
the loopback viewer URL usable from another computer.
