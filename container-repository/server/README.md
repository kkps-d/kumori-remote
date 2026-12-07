# Repository API

The Go service serves the UI and `/api/v1` from one origin. The shared software
contract is [software.schema.json](../schema/software.schema.json); YAML and JSON
use the same descriptive property names. Zero resource estimates mean unmeasured.
Definitions describe one read-only software mount and one writable player mount.
Platform describes the software; execution environment describes its runtime.
`cover_image` and optional `alternate_image` accept HTTPS URLs or uploaded artwork
paths. An empty value clears an image; older definitions may omit the alternate.

## Authentication

`POST /api/v1/login` accepts `{"password":"..."}` and returns `csrf_token` while
setting an HttpOnly, SameSite=Strict session cookie. Authenticated browser
mutations require that cookie, `X-CSRF-Token` and a same-origin request. Retrieve
the token again with `GET /api/v1/session`. `POST /api/v1/logout` invalidates the
session. Session state is in memory and expires after twelve hours.

`Authorization: Bearer TOKEN` from `REPOSITORY_CATALOG_TOKEN_FILE` permits only
`GET /api/v1/catalog` and artwork reads. It grants no admin access. All other API
routes require an admin session. Passwords/tokens are read from secret files at
startup and never appear in catalog records.

## Operations

All paths below are relative to `/api/v1`. Software/version path components use
letters, numbers, periods, underscores and hyphens, up to 80 characters, starting
with a letter or number. Bodies and responses are JSON unless noted.

| Method and path                                         | Contract                                                                                                          |
| ------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------- |
| `GET /schema`                                           | Canonical JSON Schema.                                                                                            |
| `POST /validate`                                        | Validate a YAML/JSON definition; return its normalized JSON representation. No persistence.                       |
| `GET /software`                                         | Software records, active version and retained definitions with installation status.                               |
| `POST /software`                                        | Import a YAML/JSON definition as a new software/version record. Existing versions conflict.                       |
| `PUT /software/{id}/versions/{version}`                 | Replace that definition without changing its ID or version.                                                       |
| `POST /software/{id}/versions`                          | `source_version`, `software_version`: explicitly copy metadata into a new unpublished version.                    |
| `GET /software/{id}/versions/{version}/yaml`            | Download the definition as YAML.                                                                                  |
| `POST /software/{id}/versions/{version}/activate`       | Make a published version active. No runtime image pull or usage check.                                            |
| `DELETE /software/{id}/versions/{version}/installation` | Remove installation only and clear activation if applicable.                                                      |
| `DELETE /software/{id}/versions/{version}`              | Remove that record and installation.                                                                              |
| `DELETE /software/{id}`                                 | Remove every version and installation for that software.                                                          |
| `GET /staging`                                          | Available completed staging directory names.                                                                      |
| `POST /software/{id}/versions/{version}/operations`     | `staging_directory`; publish it asynchronously and return an operation with HTTP 202.                             |
| `GET /operations`                                       | Persisted operation progress, status and errors, newest first.                                                    |
| `GET /storage`                                          | Capacity and configured NFS server, port, export, access and allowed subnet.                                      |
| `POST /artwork`                                         | Raw PNG/JPEG/GIF/WebP bytes, up to 5 MiB and 10,000 pixels per side; return `artwork_url` for either image field. |
| `GET /artwork/{name}`                                   | Uploaded artwork.                                                                                                 |
| `GET /catalog`                                          | Active, published definitions with software NFS mount information and player-storage ownership.                   |

Errors return `{"error":"actionable explanation"}`. Validation errors use 400,
missing records 404, and conflicting operations 409. Filesystem-changing jobs are
serialized; edits, activation and removal conflict with a running job. Clients
poll operation status while jobs run. Publication checks paths, relative symlinks
and file types before moving staging into its final location. It does not inspect
game contents or prove completeness. No overwrite occurs implicitly.

Installation statuses are `unpublished`, `published` and `missing-installation`.
A matching publication record makes a stored installation eligible for activation;
launch readiness remains the node's responsibility. Operations report
`entries_checked`, counting directory entries examined rather than bytes read.

Operation states are `running`, `succeeded`, `failed` and `interrupted`. Restart
recovery marks unfinished jobs interrupted and reconciles a completed publication
move before admitting another operation. Staging is preserved when path checks
fail. A failed result after a move can still have a published installation;
inspect the refreshed catalog before retrying.

Catalog entries contain `definition`, `software_storage` (`server`, `port`,
`export_path`, `protocol`, `access`) and `player_storage_owner`. Nodes must still
check mounts/resources and apply their launch overrides before execution. The
catalog never supplies private staging paths or player credentials.

`GET /healthz` is unauthenticated and checks that repository storage is present.
NFS availability and compute-node readiness are separate checks.

## Configuration

| Environment variable             | Default or requirement                                                        |
| -------------------------------- | ----------------------------------------------------------------------------- |
| `REPOSITORY_ADMIN_PASSWORD_FILE` | Required nonempty secret file.                                                |
| `REPOSITORY_CATALOG_TOKEN_FILE`  | Required nonempty secret file.                                                |
| `REPOSITORY_STORAGE_ROOT`        | `/data`; one instance owns this volume.                                       |
| `REPOSITORY_LISTEN_ADDRESS`      | `:8090`; Compose publishes only the configured LAN address.                   |
| `REPOSITORY_UI_PATH`             | `ui/dist`; `/app/ui` in the image.                                            |
| `REPOSITORY_NFS_HOST`            | `127.0.0.1`; set to the storage server's node-reachable address.              |
| `REPOSITORY_NFS_EXPORT`          | `/`; software ID/version is appended for consumers.                           |
| `REPOSITORY_NFS_PORT`            | `2049`.                                                                       |
| `REPOSITORY_LAN_SUBNET`          | `127.0.0.1/32`; informational here, enforced in NFS deployment configuration. |
