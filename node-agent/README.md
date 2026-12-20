# Node agent

A native Linux amd64 daemon for running catalog-backed game containers on one
host. Includes a scriptable CLI and a keyboard-operated TUI. It manages local
player storage, container cleanup and restart recovery, and reports current host
health/resources. See [configuration B's lifecycle contract](../docs/configurations/B/README.md).

Local operators supply player IDs through the CLI/TUI. An optional front-desk
connection adds authenticated remote Play/Stop and deployment reporting through
the [execution authority protocol](../docs/configurations/B/node-protocol.md).
Both interfaces share durable command history and the same lifecycle manager.
TURN and resource management remain planned. Operators control how many games run;
CPU/RAM limits, reservations, quotas and automatic GPU selection are not implemented.

For a fresh machine using an existing repository, follow the
[new-node setup checklist](docs/new-node.md), including registry access and
front-desk enrollment.

## Prepare the host

Use Go 1.27.4 and a local Docker Engine, with access to the private runtime registry,
NFS client support, and access to the repository's read-only catalog and NFS
export. The daemon's OS account needs Docker and GPU-tool access. Remote Docker
engines are unsupported. Runtime images are pulled on Play; player data is never migrated automatically.

Choose one GPU from `/dev/dri/by-path`. NVIDIA requires a working `nvidia-smi`
and NVIDIA Container Toolkit/CDI configuration. AMD requires its DRM card/render
nodes. The agent passes the corresponding devices and supplementary groups to
containers. Other GPU vendors are unsupported in this milestone.

From this directory, build outside tracked source:

```sh
mkdir -p ../.local/bin
go build -o ../.local/bin/node-agent ./cmd/node-agent
```

Create a private configuration directory and save the repository catalog token
in a file readable only by the daemon account. The catalog token grants no
repository administration access. For example, create `node.json` there:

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

Replace the repository address and GPU PCI address. Plain HTTP is accepted only
for private/loopback addresses or localhost; use HTTPS elsewhere. Paths resolve
relative to the configuration file. Keep the state path short enough for its
Unix socket (the full socket path must be at most 100 bytes). Keep `node_id` and
state storage stable across restarts.

Optional settings, in seconds:

| Setting                       | Default |
| ----------------------------- | ------- |
| `preparation_timeout_seconds` | 3600    |
| `startup_timeout_seconds`     | 180     |
| `stop_timeout_seconds`        | 15      |
| `reconcile_interval_seconds`  | 2       |
| `monitor_interval_seconds`    | 5       |

All must be integers from 1 through 86400. Catalog requests time out after ten seconds;
local client requests after twenty. Most Docker commands time out after fifteen
seconds; startup probes/create/start allow thirty seconds, and stop allows the
configured grace period plus fifteen seconds. An uncertain operation remains
subject to reconciliation and cleanup.

## Connect to a front desk

[Bootstrap and start the front desk](../front-desk/README.md#run), then start this
node locally with the configuration above. Run
`node-agent --config /private/node.json status --json` to obtain `nodeId` and the
persistent `stateId`; both also appear in the TUI Overview. Enroll those identities with `kind: "standalone"` through the
[admin authority API](../front-desk/README.md#http-api). Save its one-time `token`
in a mode-0600 file and keep the returned `frontDeskId`.

Stop the node daemon, add this optional object to its configuration, and restart:

```json
{
  "upstream": {
    "url": "wss://games.example.com/api/v1/authority/connect",
    "front_desk_id": "FRONT_DESK_ID_FROM_ENROLLMENT",
    "credential_file": "front-desk-token"
  }
}
```

This object extends the complete node configuration; it is not a separate config.
The credential path resolves relative to that file. Normal TLS certificate and
hostname verification is required. Development may use `ws://127.0.0.1:8080` or
literal IPv6 loopback with the same endpoint; plaintext LAN connections and
redirects are rejected. This token is separate from the repository catalog token.
Omitting `upstream` retains local-only operation.

The front desk receives a frozen, paged snapshot before new launches, then current
workload/profile changes, cached health and the deployment catalog. Resource
publication does not collect extra metrics. Catalog refresh failures retain the
previous entries as unavailable; launch validation still fetches current definitions.
The node's startup reconciliation and player-data exclusion apply to local and
remote launches alike. Repository-uploaded covers are delivered separately after
synchronization through the [artwork contract](../docs/configurations/B/node-protocol.md#cover-artwork-delivery).
Missing, oversized or externally hosted artwork falls back to a placeholder and
does not affect launch readiness. Upgrading to the artwork projection changes the
catalog revision once; existing command history and player storage are preserved.

Status/monitor JSON includes `upstream` state, change/connection/synchronization
timestamps, retry time and a sanitized reason. The CLI and TUI Overview display
connection state independently of local node health. Transient failures reconnect
with bounded backoff. Rejected credentials, identity/protocol errors, oversized
history or a superseding instance pause remote retries; fix the cause and restart.
For token rotation, install the newly returned token and restart the node. Never
change or delete state to resolve enrollment or command-history contradictions.

Games continue through a disconnect or either service's restart. The front desk
recovers uncertain outcomes from the node's durable command ledger; accepted games
are not relaunched automatically. New offline Play is rejected; an offline Stop
remains pending until reconnect and confirmed cleanup. Local CLI/TUI stays available.

## Run and control games

Use the same configuration for the daemon and its clients. Put `--config` before
the command. Run the daemon in its own terminal:

```sh
/path/to/node-agent --config /path/to/node.json serve
```

In another terminal:

```sh
/path/to/node-agent --config /path/to/node.json tui
```

The TUI has Overview, Workloads, Catalog and Users views. Use Tab or 1–4 to
switch, arrows to select, and Page Up/Down to scroll. In Catalog, press `u` to
choose a user, `/` to search games, then Enter to review and launch. If no user is
selected, launching opens the picker first. An accepted launch opens Workloads
and selects the returned workload as its state arrives. In Workloads, Enter opens details
and `s` opens Stop confirmation. Escape cancels; `q` or Ctrl+C exits.
Colors adapt to light/dark terminal backgrounds; `NO_COLOR=1` uses text markers
instead. Resource meters distinguish unavailable counters from zero usage.
Details stack at 80×24 and sit beside lists at 120×40. Long output scrolls, with
the scroll position shown in the panel border. An interactive terminal of at
least 60×18 is required; 80×24 and 120×40 are verified sizes. Terminal state is
restored on exit.

Equivalent CLI operations:

```sh
/path/to/node-agent --config /path/to/node.json catalog
/path/to/node-agent --config /path/to/node.json play --user alice --software openarena
/path/to/node-agent --config /path/to/node.json status
/path/to/node-agent --config /path/to/node.json stop --workload WORKLOAD_ID
/path/to/node-agent --config /path/to/node.json monitor --json
```

Add `--json` to ordinary client commands for structured output. `monitor` emits
one snapshot every two seconds until interrupted; `--once` prints one snapshot.
Mutations return acceptance, then complete asynchronously. Observe `status` or
the TUI for the result. Play/Stop print command and workload IDs to stderr before
submission so an ambiguous connection failure can be investigated.

To retry a delivery, reuse both `--command-id` and `--workload` with the same
operation/user/software. Client-generated commands are valid for five minutes;
the daemon accepts at most ten minutes of validity. Already recorded retries return
the original result. Command and terminal records currently have no automatic
expiry; state-file retention and pruning need a later policy.

A running workload's details include a loopback agent URL. Host the existing
[configuration A viewer](../docs/configurations/A/README.md) separately and enter
that address from a browser on this machine. Each container uses its own assigned
HTTP port. This is local direct-streaming validation; B's public TURN-only path
is not implemented yet.
Local agent connections start muted in the viewer; use **Unmute audio** in its toolbar.

Exiting the TUI or stopping the daemon leaves games running. Restart `serve`
with the same configuration to recover them. Save in-game before stopping a
workload. Containers are removed after stop; player volumes remain.

## Game display settings

The Catalog launch form includes optional width, height and FPS fields. Blank
fields use the selected game's catalog defaults, shown as placeholders. The
Effective line previews the combined settings. Use Tab/Shift+Tab or Up/Down to
move between fields and Launch; Enter advances a field or submits from Launch.
Press `r` to clear all overrides, or `u` to change users without losing the draft.
Each new launch form starts with blank overrides.

CLI Play supports independent overrides:

```sh
/path/to/node-agent --config /path/to/node.json play --user alice --software openarena --width 1920 --height 1080 --fps 120
/path/to/node-agent --config /path/to/node.json play --user alice --software openarena --fps 30
```

The second example keeps the catalog width and height. Omit all three flags to
use the full catalog profile. Values must be integers: width 320–16384 pixels,
height 240–16384 pixels and FPS 1–240. Explicit zero is invalid and does not select
the default. These settings configure the game's display when its container
starts. Viewer stream resolution/FPS controls remain separate.

The node API's `POST /v1/play` accepts an optional `display` object with independently
optional `width`, `height` and `fps` integer fields. For example, add
`"display": {"width": 1920, "fps": 120}` to a normal Play request to override those
two fields and use the current catalog height. The accepted workload's `display`
contains all three resolved values. Its `catalogEntry` retains the unmodified
catalog snapshot. The resolved display is persisted and used after a daemon
restart; legacy workloads without that field use their stored catalog profile.
Workload details and CLI status show the effective display.

Retrying a command must retain its original display overrides. Play for a user/game
that is already preparing, starting, running or stopping returns that workload unchanged.
Stop it and start a new workload to apply different display settings. Catalog
records, user profiles and other workloads are never updated by launch overrides.

## Manage local user IDs

Press **4** for Users. Existing IDs from retained workload records appear here
automatically. Press `n` to create an ID and its display name, `e` to edit the
display name, and `a` to archive or restore the selected profile. Enter selects an
active user and returns to Catalog. The Catalog picker excludes archived users.

IDs are immutable because they own player volumes. Display-name edits change the
label shown in the picker; they do not rename saves or change game usernames.
Archiving preserves profiles, saves and workload history, but blocks new launches.
Stop all of that user's workloads and wait for cleanup before archiving. Restore
the same ID to use its saves again. No user-management operation deletes volumes.

The CLI provides the same operations:

```sh
/path/to/node-agent --config /path/to/node.json users list
/path/to/node-agent --config /path/to/node.json users add --user alice --name "Alice"
/path/to/node-agent --config /path/to/node.json users rename --user alice --name "Alice Example"
/path/to/node-agent --config /path/to/node.json users archive --user alice
/path/to/node-agent --config /path/to/node.json users restore --user alice
```

Each supports `--json`. Ordinary CLI Play still registers a previously unknown ID
on its first accepted launch, preserving existing scripts. It cannot reactivate
an archived profile. Profiles are local operator identities; authentication and
front-desk accounts remain outside this milestone.

Profiles are stored alongside workloads in state format version 3. Startup
atomically upgrades version 1/2 state, importing version 1 workload owners and
adding a stable state-instance ID and typed command history. Save-volume names,
workloads and accepted command IDs are preserved. Keep backups before upgrading;
older binaries cannot read the upgraded state.

The local API exposes `GET /v1/users`, `POST /v1/users` (`userId`, optional
`displayName`), and `PATCH /v1/users/{userId}` (`displayName` and/or `archived`).
Status snapshots include all profiles in `users`, including archived ones. These
routes use the existing private socket and persist successful changes before replying.

## Monitoring and recovery

Current CPU/RAM/storage measurements and available GPU counters are informational.
The daemon samples independently of clients; TUI/CLI refreshes do not trigger new
samples. CPU utilization needs two samples. Missing counters are `null` or carry
an error, and stale/disconnected state is identified explicitly. GPU capability
labels describe runtime paths; actual codec negotiation/probing belongs to the
streamer. Storage reports cover the local Docker data filesystem, which also
backs the agent's named local player volumes.

Live game mounts are checked as UID/GID 1000 for readable read-only software and
writable player data. These checks, plus image/storage/GPU prerequisites and
user/software exclusion, remain enforced without resource limits.

If Docker is unavailable, the daemon retains the last workload state, reports
unavailable inventory and blocks Play. Stop can still be recorded for subsequent
cleanup. Unexpected owned containers block launches for operator inspection;
unrelated containers are untouched. A failed cleanup stays in Stopping and keeps
the player-data lock. Fix the reported cause and allow reconciliation to retry.
A persistence error blocks further mutations; repair storage and restart the daemon.

Accepted commands and rejections are durable. Retrying an ID returns its original
outcome even after expiry; changing its semantic payload returns a conflict. Use a
new command ID for a deliberate new attempt after fixing a rejected launch. A
persistence failure is uncertain rather than a rejection; recover storage and
restart before resolving it. See the [shared command contract](../docs/configurations/B/node-protocol.md#results-and-command-history).

The private state directory contains `state.json`, the daemon lock and the Unix
socket. The socket and state file are mode 0600; the directory is 0700. Back up
state and player volumes separately. Deleting state is not a recovery procedure:
it loses the records needed to associate existing containers with launches.

## Verify changes

```sh
gofmt -w cmd internal
go test -race ./...
go vet ./...
go build -o ../.local/bin/node-agent ./cmd/node-agent
```

Tests cover lifecycle failures, catalog validation, Linux GPU adapters, storage
persistence, private-socket integration, outbound WSS and TUI behavior. The upstream
integration suite builds the sibling front-desk module and runs its actual HTTP/WSS
service with temporary durable state and controlled runtime adapters. Python 3 enables the PTY
checks at both supported sizes. Hardware acceptance uses isolated player data and
the existing repository/viewer; remaining acceptance work is tracked in
[WORK.md](../WORK.md#configuration-b).

### Streamer credentials

State v4 preserves existing users, workloads, command history and state identity,
and adds private per-workload registration records. Protect and back up the
entire state directory; older binaries cannot read v4. Existing containers need
relaunch to receive credentials. Credential preparation needs no front-desk
connection. See the shared [registration contract](../streamer-agent/docs/game-signaling.md#configuration-b-registration-contract)
for publication, digest encoding and retry semantics.

Runtime publication, TLS trust, pull-only credentials and coordinated migration are documented in the [registry guide](../container-repository/docs/registry.md).
