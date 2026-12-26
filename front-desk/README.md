# Front desk

Single-instance Linux Go front desk with one execution authority (standalone `node-agent` in B, or `node-plexus` in C). Provides local accounts, admin/player HTTP APIs, authority enrollment, deployment observations, durable Play/Stop delivery over [execution authority v1](../docs/configurations/B/node-protocol.md), and an embedded Cirrus browser UI with authenticated relay-only playback.

See [plexus-admin.md](../docs/configurations/C/plexus-admin.md) for the deferred C worker-administration extension.

## Run

Use Go 1.27.4 with `control-protocol` beside this module:

```sh
go build -o ../.local/bin/front-desk ./cmd/front-desk
```

Create an external JSON config (paths resolve relative to the config file):

```json
{
  "public_origin": "https://games.example.com",
  "listen": "127.0.0.1:8080",
  "trusted_proxy_ips": ["127.0.0.1", "::1"],
  "state_directory": "front-desk-state",
  "development": false
}
```

- Terminate HTTPS/WSS at a reverse proxy on `public_origin` and forward HTTP and WebSocket upgrades to `listen`. CORS is disabled.
- `trusted_proxy_ips` defaults to empty (forwarding headers ignored unless the socket peer is an explicitly listed literal IP). The proxy must overwrite untrusted incoming `X-Forwarded-For`; chains are walked right-to-left to the first untrusted address.
- `"development": true` allows a literal-loopback HTTP origin (such as `http://127.0.0.1:8080`) and relaxes cookie `Secure` to match.
- Login throttling tracks per-client IP and per-username buckets; successful login clears only the username bucket.

Bootstrap the first admin (requires an empty account store and a mode-0600 password file with 12–128 chars), then remove the password file and start the service:

```sh
/path/to/front-desk bootstrap-admin --config /private/front-desk.json \
  --username operator --password-file /private/bootstrap-password
/path/to/front-desk serve --config /private/front-desk.json
```

Usernames are normalized to lowercase (3–32 chars, `[a-z0-9_]` start, `[a-z0-9._-]`). Accounts are operator-created and receive an immutable deployment `playerId` (supply `playerId` at creation to adopt existing local saves).

## Browser UI

Requires Node.js 24+ to build (not needed at runtime). From the repo root:

```sh
npm ci --prefix web
npm ci --prefix web-stream-client
npm --prefix web-stream-client run build -w @kumori/web-stream-client
npm ci --prefix front-desk
npm --prefix front-desk run build
```

Set `ui_directory` in the front-desk config to `front-desk/ui/dist` (or a copy) and restart `front-desk serve`. Omitting `ui_directory` runs API-only; a configured directory without `index.html` fails startup.

- Credentials returned by authority enrollment or rotation are shown once: save to a mode-0600 file on the node and restart the authority (re-enabling a disabled authority also requires restarting it).
- Closing playback, navigating away, or signing out ends only the viewer session — never the game. Press **Ctrl+Alt+Home** to release input and focus viewer controls.
- For workloads with a gamepad, use [Pair phone controller](../web-stream-client/headless/docs/controller.md#pair-a-phone-with-a-viewer) in the stream viewer's **Touch controller** menu.
- To expose the player Lobby directory, enable [lobby networking on the Configuration B node](../node-agent/README.md#enable-configuration-b-lobbies).
- For Vite dev, set `public_origin` to `http://127.0.0.1:5174`, `listen` to `127.0.0.1:8080`, `"development": true`, and run `npm --prefix front-desk run dev`.

## HTTP API

JSON request/response bodies (except HTTP 204); errors return `{"error":"..."}`, persistence failures return 503.

- **Auth:** `POST /api/v1/auth/login` (`{username, password}`) sets `kumori_session` (8h TTL) and returns `csrfToken`. Send `X-CSRF-Token` on all mutations; browser `Origin` must match `public_origin`. `GET /api/v1/auth/session` and `POST /api/v1/auth/logout` inspect/end sessions.
- **Play/Stop idempotency:** Mutations require an `Idempotency-Key` (≥128 random bits, scoped to the actor). Reuse with a different payload returns 409; a new attempt after rejection needs a new key. HTTP 202 means intent was persisted; observed state arrives separately.
- **Authority enrollment:** `POST /api/v1/admin/authority` with `{"authorityId","kind":"standalone"|"plexus","stateId"}` returns `frontDeskId` and a one-time bearer `token`. Only one authority may be enrolled; configure it in [node-agent](../node-agent/README.md#connect-to-a-front-desk).
- **Routes:**
  - Admin: `/api/v1/admin/accounts`, `/api/v1/admin/accounts/{id}`, `/api/v1/admin/accounts/{id}/password`, `/api/v1/admin/authority`, `/api/v1/admin/authority/token`, `/api/v1/admin/workloads`, `/api/v1/admin/play`, `/api/v1/admin/workloads/{id}/stop`
  - Player: `/api/v1/catalog`, `/api/v1/workloads`, `/api/v1/play`, `/api/v1/workloads/{id}/stop`
  - Lobbies: `GET /api/v1/lobbies`, `POST /api/v1/lobbies/{create|join|leave}` ([authority contract](../docs/configurations/B/node-protocol.md#lobby-authority))
  - Authority WSS: `/api/v1/authority/connect` (subprotocol `kumori.authority.v1`)

## TURN and viewer operation

Set both `turn_address` (`IPv4:port`, e.g. `203.0.113.10:3478`) and `turn_secret_file` (mode-0600 file with coturn's 64-hex-char `static-auth-secret`), or neither. Omitting both keeps management working with playback unavailable; partial/invalid config fails startup. Initial support is IPv4 UDP relay only (no hostnames, IPv6, TCP/TLS TURN, or STUN fallback).

See [game-signaling.md](../streamer-agent/docs/game-signaling.md#authenticated-front-desk-viewer-contract) for streamer registration, viewer routes, and teardown semantics.

## State and recovery

`state_directory` holds `front-desk.sqlite` (including deduplicated cover artwork and streamer digest grants/tombstones), WAL/SHM sidecars, and the lock file. Schema migrations run automatically under the lock; unknown versions fail closed and older binaries cannot read newer schemas. Stop `front-desk` before backing up the entire state directory; back up authority/player data separately.

### Investigating a recovery fault

If the admin observation reports `recoveryFault`:

1. Stop and back up both front-desk and authority state directories (treat copies as credentials).
2. Compare the retained command result against the authority's local command history and Docker ownership labels; resolve uncertain acceptance via lookup (a failed lookup does not prove non-execution).
3. Repair storage/connectivity and resynchronize the same authority. If the fault persists, restore a matching state pair or run an explicit migration with save backups. Never delete history, clear `recoveryFault`, or replace state IDs to bypass a conflict.

## Verify

```sh
gofmt -w cmd internal
go test -race ./...
go vet ./...
CGO_ENABLED=0 go build -o /tmp/front-desk ./cmd/front-desk
```

After building the UI, run `npm run test:browser` from this directory (install Chromium via `npx playwright install chromium` or set `KUMORI_BROWSER_PATH`).
