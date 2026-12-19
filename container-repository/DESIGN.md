# Container repository v1

`container-repository` supersedes `containerz`. It distributes build definitions,
software metadata and immutable installations over the LAN. Runtime images contain
dependencies and launchers; operators supply game files separately.

## Ownership

| Module                 | Owns                                                                                                                            |
| ---------------------- | ------------------------------------------------------------------------------------------------------------------------------- |
| `container-repository` | Image definitions, metadata, publication, software storage and read-only shares.                                                |
| `node-plexus`          | Shared writable player data, its shares, session coordination and placement.                                                    |
| `node-agent`           | Docker volumes, launch readiness, resource budgeting, launch overrides and containers. Local player volumes in standalone mode. |
| `front-desk`           | Player catalog, access authorization and launch requests.                                                                       |

Enrolled nodes support every package's architecture, graphics and runtime needs.
Placement depends on available resources and storage readiness.

## Definitions and manual versions

Git contains shareable Dockerfiles, launchers, starter configuration, YAML templates
and preparation guides. Game payloads, player data, secrets and deployment overrides
stay outside Git. A clean checkout and documented public dependencies suffice to
build runtime images.

Deployed YAML is authoritative; Git templates never overwrite it automatically.
One explicitly named version covers all software properties. Edits do not create
versions or snapshots. Creating a version copies metadata, not installations.
Keep one active version per software and retain other versions until admin deletion.
Admins accept the reproducibility and rollback limits of editing versions in place.
Nodes may override launch defaults and must budget for the effective profile.

## Publication and storage

One service instance owns one repository volume, separating staging, published
software and private service state. Only published installations are exported
read-only through NFS. Metadata and operation results use atomic file replacement,
without a database or Docker socket access.

Operators prepare and test installations before staging them. Publication checks
path confinement, relative links and file types, then writes a small identity record
and renames the directory on the same filesystem. It does not hash game files or
assert that an installation is complete or runnable. **Published** means stored
and available for activation; nodes and launchers check launch readiness.

Filesystem changes are serialized. Failed checks retain staging; restart recovery
reconciles completed moves and marks unfinished operations interrupted. Replacement
requires explicit removal and reimport. Admins ensure installations are idle before
replacement, activation or deletion; the repository makes no session-usage queries
and never deletes player data.

Games use read-only software files with separate writable saves, settings, prefixes
and caches. Managed player storage uses Docker-managed NFS volumes from
`node-plexus`, so nodes share the same files without synchronization. One session
per user/software is a future plexus requirement. Standalone nodes use named local
volumes. Defer games requiring substantial changes to support this layout.

## Deployment limits

The same-origin admin UI/API uses one password and browser sessions; consumers
use a separate read-only token. Compose owns LAN bindings and NFS exports; the UI
displays that configuration. Image builds remain terminal commands.

Defer public hosting, roles, storefront integration, installers, automatic updates,
mod management, OverlayFS, replication, local software caches and automatic cleanup.
Deployment and development instructions live in [README.md](README.md); the
[API contract](server/README.md) and [software schema](schema/software.schema.json)
define integration. Track outstanding acceptance work in [STATUS.json](../STATUS.json).
