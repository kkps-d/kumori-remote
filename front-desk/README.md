# Front desk

Single-instance Linux Go front desk with exactly one execution authority: a
standalone node in B or node-plexus in C. Provides local accounts, admin/player
HTTP APIs, authority enrollment, deployment observations and durable Play/Stop
delivery over [execution authority v1](../docs/configurations/B/node-protocol.md).
It uses SQLite and a separate storage adapter; PostgreSQL requires a future adapter
and data migration. Includes a Cirrus browser UI for players and administrators.
Includes authenticated embedded playback. Public TURN acceptance, plexus implementation,
billing and display-restart flow remain separate milestones.

The proposed [plexus administration extension](../docs/configurations/C/plexus-admin.md)
will add admin-only worker operations forwarded to a capable plexus. Those routes
are not implemented and do not apply to standalone nodes; bindings remain excluded.

## Run

Use Go 1.27.4. Keep `control-protocol` beside this module in the checkout.
From this directory:

```sh
go build -o ../.local/bin/front-desk ./cmd/front-desk
```

Create an external JSON config, with paths relative to that config:

```json
{
  "public_origin": "https://games.example.com",
  "listen": "127.0.0.1:8080",
  "trusted_proxy_ips": ["127.0.0.1", "::1"],
  "state_directory": "front-desk-state",
  "development": false
}
```

Terminate HTTPS/WSS at a reverse proxy on the configured public origin and forward
HTTP and WebSocket upgrades to the loopback listener. CORS remains disabled.
`trusted_proxy_ips` defaults to an empty list: forwarding headers are ignored unless
the socket peer is an explicitly trusted literal IP. For the local Caddy example,
trust loopback as shown above. The proxy must overwrite untrusted incoming
`X-Forwarded-For`; the supplied Caddy example does so. Trusted chains are walked
right to left to the first untrusted address. Malformed trusted headers are rejected;
missing headers fall back to the peer address. Never trust client-controlled peers
or broad network ranges. Login failure buckets are per client and username;
concurrent checks reserve allowance, while busy/storage errors do not count as
credential failures. Successful login clears the username bucket, not the IP bucket.
Development allows `"development": true` with a literal-loopback HTTP origin such as
`http://127.0.0.1:8080`; it changes cookie security to match the origin scheme.

Before first startup, create a private password file (mode 0600) containing a
12–128-character password, then bootstrap the first administrator:

```sh
/path/to/front-desk bootstrap-admin --config /private/front-desk.json \
  --username operator --password-file /private/bootstrap-password
/path/to/front-desk serve --config /private/front-desk.json
```

Bootstrap requires an empty account store and exclusive state-directory access.
Remove the bootstrap password file afterward. All later administration uses the
HTTP API. Usernames are case-insensitive, normalized to lowercase, and use 3–32
letters, numbers, dots, hyphens or underscores; the first character is a letter,
number or underscore. Accounts are operator-created; there is no public signup.
Every account receives a stable deployment player ID automatically. To adopt
existing local saves, supply `playerId` when an administrator creates the account.
The ID is unique and immutable; there is no per-node binding operation. Login
accounts/passwords remain at front desk, while the execution authority owns saves.

## Browser UI

Use Node.js 24 or newer to build the UI. From the checkout root:

```sh
npm ci --prefix web
npm ci --prefix web-stream-client
npm --prefix web-stream-client run build -w @kumori/web-stream-client
npm ci --prefix front-desk
npm --prefix front-desk run build
```

Set `ui_directory` in the private front-desk config to the absolute path of
`front-desk/ui/dist`, or to a copy of that built directory. Relative paths resolve
beside the config file. Restart `front-desk serve` and open its configured public
origin. Go serves the UI and API on the same origin; Node.js is not needed at
runtime. Omitting `ui_directory` keeps API-only operation. A configured directory
without a built `index.html` stops service startup with an actionable error.

Sign in with an existing account. Players browse the published library, launch
with optional display overrides and stop their own games. Administrators also
manage accounts, authority enrollment/credentials, observations and account-bound
workloads. Unmapped local workloads remain read-only. Credentials returned by
enrollment or rotation are shown once: save them privately, restrict the node
credential file to mode 0600 and restart the authority. Re-enabling a previously
disabled authority also requires restarting it after its authorization pause.

HTTP acceptance is shown separately from observed game state. Connection failures
retain stale observations; pending Stops wait for confirmed cleanup. An uncertain
Play/Stop can be retried explicitly with its original idempotency key. Pending
request bodies/keys are kept per tab and account; passwords, session credentials
and CSRF tokens are not written to browser storage. Closing the page or signing
out does not stop games. In My games, use **Open stream** on a stream-ready owned
workload. Launch remains separate. The embedded viewer provides audio activation,
fullscreen, mouse/touch input and live settings using the existing viewer controls.
Press **Ctrl+Alt+Home** to release input and focus the controls. Closing playback,
navigation and signing out end only the viewer session. Stop still requires saving
in-game and the workload Stop action. A replaced viewer stays disconnected until
you explicitly reconnect; connection-loss and capture failures retain their reasons.

For Vite development, set `public_origin` to `http://127.0.0.1:5174`, keep the Go
listener at `127.0.0.1:8080`, enable `development`, and run:

```sh
npm --prefix front-desk run dev
```

The browser uses port 5174 and Vite proxies `/api` to the backend. This origin
setting is required for CSRF/origin validation; do not open the UI on another
hostname. The shared components and licensed fonts come from the `web` workspace.

The obsolete `local_viewer_origin` configuration is no longer accepted. Remove it
from private configs and use Open stream. Node-agent direct CLI playback and
configuration A's standalone viewer remain available independently.

## HTTP API

Every body is one JSON object. Responses are JSON except HTTP 204. Errors contain
`error`; persistence failures return 503. Authenticate with
`POST /api/v1/auth/login` using `username` and `password`. Retain the
`kumori_session` cookie and returned `csrfToken`. Send that token in
`X-CSRF-Token` for subsequent mutations. Browser origins must match `public_origin`.
Sessions expire eight hours after login; password reset, role/enabled changes and
logout revoke them. `GET /api/v1/auth/session` returns the account and CSRF token;
`POST /api/v1/auth/logout` logs out.

For example, save responses containing credentials only in a private directory:

```sh
umask 077
curl -sS -c cookies.txt -H 'Content-Type: application/json' \
  --data-binary @login.json https://games.example.com/api/v1/auth/login > login-result.json
```

`login.json` contains your username/password. Read `csrfToken` from the response
and use it for authenticated mutations, for example authority enrollment:

```sh
curl -sS -b cookies.txt -H 'Content-Type: application/json' \
  -H "X-CSRF-Token: $CSRF_TOKEN" \
  --data '{"authorityId":"gaming-host","kind":"standalone","stateId":"EXPECTED_STATE_ID"}' \
  https://games.example.com/api/v1/admin/authority
```

Use the authority's persisted state ID. Enrollment returns `authority`,
`frontDeskId` and a random bearer `token` once. Install the token privately on the
standalone node or plexus. For C use `kind: "plexus"`; workers are never enrolled
at the front desk. A second enrollment is rejected even while the existing
authority is disabled or offline. Token rotation does not replace authority/state
identity. The peer connects to `/api/v1/authority/connect` using WSS subprotocol
`kumori.authority.v1`; see the shared protocol for reporting and recovery.

For a standalone authority, [configure node-agent upstream](../node-agent/README.md#connect-to-a-front-desk)
with this credential, the returned front-desk identity and the public WSS endpoint.
Node-plexus worker/storage implementation remains pending.

| API                                    | Method and request                                                                                                                                |
| -------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------- |
| `/api/v1/admin/accounts`               | GET lists accounts and deployment player IDs; POST creates `{username,password,role,playerId?}`. Omit `playerId` to generate one.                 |
| `/api/v1/admin/accounts/{id}`          | PATCH `{enabled?,role?}`. The final enabled admin is protected.                                                                                   |
| `/api/v1/admin/accounts/{id}/password` | POST `{password}`; revokes existing sessions.                                                                                                     |
| `/api/v1/admin/authority`              | GET returns one authority and its readiness/observations; POST `{authorityId,kind,stateId}` enrolls; PATCH `{enabled}` enables/disables it.       |
| `/api/v1/admin/authority/token`        | POST rotates the credential and returns `{token}` once; the previous connection closes.                                                           |
| `/api/v1/catalog`                      | GET returns `games` with names, versions, descriptions, launch defaults, availability and an opaque game `catalogRevision`.                       |
| `/api/v1/workloads`                    | GET returns owned `workloads`: game/version, public workload ID, desired/status/state, available display settings, timestamps and a stale marker. |
| `/api/v1/play`                         | POST `{softwareId,softwareVersion,catalogRevision,display?}` from the game catalog. Player storage identity comes from the account.               |
| `/api/v1/workloads/{id}/stop`          | POST `{}`. Use the public `workloadId` returned by Play or the workload list; save in-game first.                                                 |
| `/api/v1/admin/workloads`              | GET includes all intents and observations.                                                                                                        |
| `/api/v1/admin/play`                   | POST Play fields plus `accountId`, using the deployment report revision and that account's player ID.                                             |
| `/api/v1/admin/workloads/{id}/stop`    | POST `{}` for an account-bound workload.                                                                                                          |

Play/Stop require an `Idempotency-Key` stable identifier (generate at least 128 random
bits). A key is scoped to the authenticated actor; reuse with another operation or
payload returns 409. Matching retries return the same current workload view even after
reconnect or restart. A new attempt after rejection needs a new key. HTTP 202 means
intent was persisted; node acceptance and observed lifecycle are reported separately.

A player launch example:

```sh
curl -sS -b cookies.txt -H 'Content-Type: application/json' \
  -H "X-CSRF-Token: $CSRF_TOKEN" -H "Idempotency-Key: $REQUEST_ID" \
  --data '{"softwareId":"openarena","softwareVersion":"0.8.8","catalogRevision":"GAME_CATALOG_REVISION","display":{"fps":45}}' \
  https://games.example.com/api/v1/play
```

Use the version and opaque `catalogRevision` returned for the game by
`GET /api/v1/catalog`. It is scoped to the signed-in account and selected game;
the front desk validates it, then supplies the authority's report revision internally.
Display fields remain independent optional launch overrides. Optional `coverUrl`
points to an authenticated same-origin artwork route; source repository addresses
and credentials are never included.

Players see the deployment game library and their own workloads. Explicit
projections, including Play/Stop responses, omit authority/player identities,
internal aliases and management details. The initial product policy allows
enabled accounts to launch published games; no assignment/binding is needed.
No player route accepts a host or player-storage identity. Management and account
player IDs are admin-only, and catalog entries have no per-node read API.

The front desk holds one catalog, one observation and one active authority
connection. It does not choose hosts or maintain worker registries. The
standalone node owns local saves in B; plexus owns shared saves and worker
placement in C. Temporary loss of the authority leaves games visible with
`available: false`; a fresh Play returns 409. Existing workloads and their player
IDs are retained across reconnects. Product policy remains at the front desk;
commands carry no billing state or tier names. Logout/service exit does not stop games.

## State and recovery

The private state directory contains `front-desk.sqlite`, SQLite WAL/SHM sidecars
and the ownership lock. Automatic schema migrations run under that lock; unknown
schema versions fail closed. Stop the daemon before copying the entire state
directory for backup. Preserve the database's service identity, outbox and history
together. Player data remains under the authority's ownership and needs its own backup.

On restart, the retained deployment observation are offline until authenticated synchronization.
Incomplete snapshots never replace them. New Play is blocked while offline, stale,
or recovering; Stop remains pending for delivery after reconciliation. Recovery
uses the shared protocol's lookup/alias/cancellation rules. Accepted Stop remains
pending until a terminal workload observation arrives. There is no automatic
workload restart or automatic command/history pruning.

Contradictory authority history sets `recoveryFault` in the admin observation and
blocks conflicting dispatch. Restore matching state or investigate the discrepancy;
do not delete outbox/history to retry. Authority ID, kind, state ID and account
player IDs are immutable. Replacing the authority (including B-to-C conversion)
or reassigning saves requires explicit migration, never automatic failover.

Schema v2 upgrades the earlier experimental multi-node schema atomically when it
contains zero or one enrolled node. It preserves service identity, account/session
credentials, player IDs from existing bindings, catalog/workload history,
accepted/rejected command results and HTTP idempotency records. Unmapped accounts
receive stable IDs. Old node/binding tables are removed. Multi-node or conflicting
ownership state stops the upgrade without changing the database; consolidate it
explicitly before retrying. Back up before upgrading; old binaries cannot read v2.

Schema v3 adds durable artwork mappings and content-deduplicated raster bytes in
the same SQLite database. Migration preserves accounts, sessions, service identity,
observations and command history. Include artwork in database backups; there is no
separate image directory. Back up before upgrading; schema v2 binaries cannot read v3.

The abandoned node registry/binding HTTP routes and standalone-only management
handshake have been removed. Update experimental clients to the singular authority
API and new protocol; there are no compatibility aliases.

## Verify

```sh
gofmt -w cmd internal
go test -race ./...
go vet ./...
CGO_ENABLED=0 go build -o /tmp/front-desk ./cmd/front-desk
```

Tests exercise real HTTP and WebSocket endpoints with durable simulated standalone/plexus authorities,
including two-user ownership, display overrides, reconnect and restart recovery.
After building the UI, run `npm run test:browser` from this module. Playwright starts
a real temporary front-desk service with durable simulated execution and tests
player/admin flows, access isolation, idempotent recovery, artwork and accessibility.
Install Chromium with `npx playwright install chromium`, or set
`KUMORI_BROWSER_PATH` to an existing Chrome/Chromium executable.
The node-agent suite also exercises this service with the real outbound adapter.
NVIDIA OpenArena control-plane acceptance covers playback/input, saved settings,
service restarts and offline Stop through the local viewer. A deployed HTTPS
reverse proxy and public streaming remain separate acceptance work.

### Streamer registration storage

Schema v4 adds durable streamer digests and revocation tombstones while retaining
service identity, accounts, deployment player IDs and history. Back up the entire
state directory before upgrading; older binaries cannot read v4. The
[registration contract](../streamer-agent/docs/game-signaling.md#configuration-b-registration-contract)
defines authentication, viewer routes and restart behavior. This receiver forwards
authenticated viewer signaling and embedded playback; public TURN acceptance remains
pending.

### TURN and viewer operation

Set both `turn_address` (`IPv4:port`, for example `203.0.113.10:3478`) and
`turn_secret_file` in the front-desk JSON configuration, or neither. The file must
be a private regular file (0600, no group/world permissions) containing coturn's
64 lowercase hexadecimal `static-auth-secret`, optionally followed by a newline.
Keep the file and machine-specific configuration outside tracked files. A missing
pair keeps management operational and makes playback unavailable; configure both
and restart front desk to enable playback. Partial/invalid configuration fails
startup with an operator-specific error. Never put the secret in a URL or logs.

Initial support matches the existing coturn deployment: IPv4, UDP relay only.
Hostnames, IPv6, TCP/TLS TURN and STUN/direct fallback are unsupported. Provision
coturn with REST shared-secret authentication, the matching secret, reachable UDP
3478 (or the selected port), and its configured UDP relay port range. These notes
do not authorize infrastructure changes or deployment.

The [shared viewer contract](../streamer-agent/docs/game-signaling.md#authenticated-front-desk-viewer-contract)
defines endpoints, limits and recovery. HTTP forwarding works with raw SDP and
WHEP-style Location responses for authenticated headless clients. The front-desk
adapter supplies same-origin cookie authentication and CSRF to the
headless HTTP connector, validates session URLs before HTTP/SSE access and fetches
temporary ICE credentials for relay-only transport. SSE uses cookies without tokens
in URLs. Sessions are volatile and may be reopened after service restart once
management is fresh; durable grants, workload identities and
save volumes are preserved. Viewer teardown/logout does not stop games.

The browser suite also runs an isolated real HTTP/auth/storage/WSS receiver with
simulated streamer replies and deterministic WebRTC media. This verifies adapter
and UI lifetimes, not public TURN reachability or physical input/audio delivery.
Thread 4 deployment and public acceptance are deferred until the user transfers
ignored credentials from the other node and explicitly instructs the cutover.

### Investigating a recovery fault

Read the administrator authority observation's `recoveryFault` and identify the
specific conflicting command/workload before attempting recovery. Save private
copies of both front-desk and authority state using their normal stopped-service
backup procedures; record the matching service/state/player identities. Treat
these copies as credentials because they contain tokens and password hashes.
Compare the retained command result with the authority's local command history
and current Docker ownership labels. Resolve uncertain acceptance through lookup;
a failed or unavailable lookup does not mean that execution never happened.

Repair storage/connectivity first and resynchronize the same authority. If the
fault survives, restore a matching state pair or plan an explicit migration with
save backups and a rollback. Do not clear `recoveryFault`, delete history, replace
state IDs or mint a new command merely to bypass the conflict. There is no safe
unconditional reset command. Public acceptance requires a functioning deployed
front desk, HTTPS and TURN; SSH access alone does not establish that they run.
