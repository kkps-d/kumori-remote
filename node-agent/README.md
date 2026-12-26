# Node agent

Native Linux amd64 daemon for running catalog-backed game containers on one host, with a scriptable CLI and TUI. Manages local player volumes, container cleanup, restart recovery, and host health/resource reporting. See [configuration B's lifecycle contract](../docs/configurations/B/README.md) and [execution authority v1](../docs/configurations/B/node-protocol.md).

Resource limits, quotas, and automatic GPU selection are not implemented; operators control how many games run.

## Prepare the host

Requires Go 1.27.4, a local Docker Engine (remote engines are unsupported), NFS client support (`sudo modprobe nfs` if modular), and access to the repository's catalog, private runtime registry (see [registry.md](../container-repository/docs/registry.md)), and read-only NFS export. The daemon account needs Docker and GPU-tool access.

Choose one GPU from `/dev/dri/by-path`:
- **NVIDIA:** working `nvidia-smi` and NVIDIA Container Toolkit/CDI.
- **AMD:** DRM card and render nodes.

Build from this directory:

```sh
mkdir -p ../.local/bin
go build -o ../.local/bin/node-agent ./cmd/node-agent
```

Create a private config directory with a mode-0600 catalog token file and `node.json` (paths resolve relative to the config file):

```json
{
  "node_id": "gaming-host",
  "state_directory": "state",
  "repository_url": "http://REPOSITORY_LAN_IP:8090",
  "catalog_token_file": "catalog-token",
  "registry_host": "registry.example.com:5443",
  "registry_credentials_file": "registry-credentials.json",
  "gpu_pci": "0000:01:00.0"
}
```

- Plain HTTP for `repository_url` is accepted only for private/loopback addresses or `localhost`.
- Keep `state_directory` short enough that the Unix socket path is ≤100 bytes. Keep `node_id` and state storage stable across restarts.
- Optional integer timeouts/intervals (1–86400s): `preparation_timeout_seconds` (3600), `startup_timeout_seconds` (180), `stop_timeout_seconds` (15), `reconcile_interval_seconds` (2), `monitor_interval_seconds` (5).
- Internal timeouts: catalog 10s, local client 20s, general Docker 15s, Docker create/helper probes 60s, start 30s, stop grace + 15s.

## Virtual controllers

Virtual controllers are enabled by default for new workloads. Hosts need the
`uinput`, `uhid`, and `hidraw` kernel support, with `/dev/uinput` and `/dev/uhid`
available as character devices. The node reports a `virtualGamepad` health check
and rejects launches with missing prerequisites. Load host modules through your
usual boot configuration; the agent does not load them automatically.

Runtime images must declare `io.kumori.virtual-gamepad=1` and contain the
[controller runtime](../container-repository/images/streamer/README.md#optional-virtual-controller).
Older images fail launch until rebuilt/refreshed. To run without controller
support, set `"virtual_gamepad": false` in `node.json`. Changes affect new
containers; running workloads retain their original devices and configuration.

Each workload starts with Xbox 360 attached. The existing stream viewer can
switch it to DualSense. The node supplies protected creation handles, dynamic
input/hidraw device rules, and `no-new-privileges`; the runtime publishes devices
into the container's private `/dev`. The controller API remains workload-local
and its port is never published by the node. Catalog launch environments cannot
override the controller activation, profile, publishing, or port variables.

## Connect to a front desk

1. [Bootstrap and start front-desk](../front-desk/README.md#run) and start `node-agent` locally.
2. Run `node-agent --config /private/node.json status --json` to get `nodeId` and `stateId`.
3. Enroll with `kind: "standalone"` via the [admin authority API](../front-desk/README.md#http-api) and save the one-time `token` to a mode-0600 file.
4. Stop `node-agent`, add `upstream` to `node.json`, and restart:

```json
{
  "upstream": {
    "url": "wss://games.example.com/api/v1/authority/connect",
    "front_desk_id": "FRONT_DESK_ID_FROM_ENROLLMENT",
    "credential_file": "front-desk-token"
  }
}
```

Plain `ws://` is allowed only to literal loopback for development; redirects are rejected. Omitting `upstream` keeps local-only operation. For private-CA test or LAN deployments, optional `upstream.ca_bundle_file` bind-mounts a read-only CA bundle into registered game containers at `/run/kumori/ca-bundle.crt` with `SSL_CERT_FILE` set, keeping private test CAs out of runtime images.

Transient failures reconnect with bounded backoff; rejected credentials, identity/protocol errors, or a superseding instance pause retries until fixed and restarted. Games keep running across disconnects or restarts of either service; local CLI/TUI remains available.

## Enable Configuration B lobbies

Upgrade both front-desk and node-agent. Lobby networking requires Docker Engine
28 or later, kernel nftables support, and the IPv4 TURN deployment used for
Configuration B. Build the helper on the node from the repository root:

```sh
docker build -t kumori/lobby-network:local node-agent/lobby-network
```

Add this optional block to the node's existing configuration and restart the
agent. Use the address that serves the configured front-desk hostname and your
coturn listener and relay port range.

```json
{
  "lobby_network": {
    "helper_image": "kumori/lobby-network:local",
    "signaling_ip": "203.0.113.10",
    "turn_address": "203.0.113.10:3478",
    "turn_relay_first": 49160,
    "turn_relay_last": 49200
  }
}
```

In **Lobbies**, create a room, share its code, and have the other players join.
When the room is ready, return to **Play** and launch a game. Relaunch a game
that was already running before you joined. Test LAN discovery and joining
inside the game. Leaving removes the lobby interface while the game and stream
can continue.

The lobby workload allowlist limits its internet access to signaling and TURN.
Games that require other internet services can use their usual solo launch
outside a lobby. If a room stays in preparation, check that the helper image is
available on the same Docker Engine and that it can create bridges. If a lobby
launch fails, check the workload diagnostic and the configured signaling and
TURN endpoints. Have players leave their rooms before disabling the feature.
The first lobby creation upgrades node state to v5, which requires a
lobby-capable node-agent.

## Run and control games

Put `--config` before the subcommand. Run the daemon and TUI in separate terminals:

```sh
/path/to/node-agent --config /path/to/node.json serve
/path/to/node-agent --config /path/to/node.json tui
```

**TUI keys:** `Tab` / `1`–`4` switch views (Overview, Workloads, Catalog, Users); `u` picks user, `/` searches, `Enter` opens details/launch, `s` stops, `Esc` cancels, `q`/Ctrl+C exits. Requires ≥60×18 terminal; `NO_COLOR=1` disables color.

**CLI equivalents** (add `--json` for structured output):

```sh
/path/to/node-agent --config /path/to/node.json catalog
/path/to/node-agent --config /path/to/node.json play --user alice --software openarena
/path/to/node-agent --config /path/to/node.json status
/path/to/node-agent --config /path/to/node.json stop --workload WORKLOAD_ID
/path/to/node-agent --config /path/to/node.json monitor --json
```

- Play/Stop print command and workload IDs to stderr before submission. To retry an ambiguous delivery, reuse `--command-id` and `--workload` with the same payload (5m client validity, 10m max accepted).
- Standalone (non-registered) running workloads expose a loopback agent URL for direct playback with the [configuration A viewer](../docs/configurations/A/README.md) (starts muted on localhost). Registered front-desk workloads bind direct HTTP to container loopback without host port publication.
- Stopping the daemon or TUI leaves games running; save in-game before stopping a workload. Containers are removed on stop; player volumes remain.

## Game display settings

Catalog launch forms and CLI Play accept independent optional overrides:

```sh
/path/to/node-agent --config /path/to/node.json play --user alice --software openarena --width 1920 --height 1080 --fps 120
/path/to/node-agent --config /path/to/node.json play --user alice --software openarena --fps 30
```

Valid ranges: width `320–16384`, height `240–16384`, FPS `1–240` (0 is invalid; omit to use catalog defaults). Resolved settings persist on the workload and never modify catalog entries. Play for an occupied user/software slot returns the existing workload unchanged.

## Manage local user IDs

IDs are immutable because they own player volumes; renaming changes only the display label. Archiving blocks new launches without deleting saves (stop active workloads first).

```sh
/path/to/node-agent --config /path/to/node.json users list
/path/to/node-agent --config /path/to/node.json users add --user alice --name "Alice"
/path/to/node-agent --config /path/to/node.json users rename --user alice --name "Alice Example"
/path/to/node-agent --config /path/to/node.json users archive --user alice
/path/to/node-agent --config /path/to/node.json users restore --user alice
```

In the TUI Users view (`4`): `n` add, `e` rename, `a` archive/restore, `Enter` select for Catalog. CLI Play auto-registers unknown IDs on first launch (never reactivates archived ones).

## Monitoring and recovery

- CPU/RAM/storage/GPU metrics are informational and sampled independently of clients; missing counters are `null` or carry an error.
- Game mounts are verified as UID/GID 1000 (read-only software, writable player volume).
- If Docker is unavailable or unexpected owned containers appear, Play is blocked fail-closed while Stop remains recordable.
- Accepted commands and rejections are durable (see [command contract](../docs/configurations/B/node-protocol.md#results-and-command-history)); a persistence failure is uncertain and blocks further mutations until storage is repaired and the daemon restarted.
- `state_directory` (mode 0700) holds `state.json` (mode 0600, including private per-workload streamer registration records and any lobby state), lock, and Unix socket. Back up state and player volumes separately; never delete state as a recovery step. Existing containers need relaunch to receive new streamer credentials.

See [game-signaling.md](../streamer-agent/docs/game-signaling.md#configuration-b-registration-contract) for streamer registration and [registry.md](../container-repository/docs/registry.md) for runtime distribution.

## Verify changes

```sh
gofmt -w cmd internal
go test -race ./...
go vet ./...
go build -o ../.local/bin/node-agent ./cmd/node-agent
```
