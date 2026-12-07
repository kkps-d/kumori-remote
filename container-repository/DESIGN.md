# Container repository: first iteration

Status: agreed scope; implementation pending.

`container-repository` supersedes `containerz` and the planned `images` module.
It owns runtime image definitions, software metadata, and storage and LAN shares
for immutable software installations. Runtime images contain launchers,
dependencies, the streaming agent and initial preferences, with no game payload.

## Ownership

| Module                 | Responsibility                                                                                                                          |
| ---------------------- | --------------------------------------------------------------------------------------------------------------------------------------- |
| `container-repository` | Build definitions, catalog, installation import and verification, publication, storage and read-only shares.                            |
| `node-plexus`          | Shared writable user data and its shares, session coordination and workload placement.                                                  |
| `node-agent`           | Configure Docker volumes, check launch readiness, apply launch overrides and manage containers. Own local user data in standalone mode. |
| `front-desk`           | Present the catalog and authorize software access and launches.                                                                         |

All enrolled nodes must support every published software package's architecture,
graphics capabilities and runtime requirements. Placement considers resource
availability and storage readiness rather than software compatibility.

## Source distribution and local inputs

Keep Dockerfiles, build scripts, launchers, shareable starter configuration,
metadata templates and build guides in Git so others can build their own runtime
images. Document the prerequisite image build order. Runtime builds must not
require game payloads or access to the original deployment.

Keep installers, installed game files, player data, credentials and deployment
overrides outside tracked source. Each software guide explains the supported
edition/file layout, expected executable paths, runtime build and installation
import steps. Link separate acquisition or preparation instructions where needed;
users supply their own files out of band. Installation tooling remains outside
the repository service's first iteration.

Exact game-file availability and identical installations across deployments are
not guaranteed. Validate required paths and any declared checksums, and document
the installation tested with each definition. Shared metadata templates must not
require another operator's private paths or image registry.

## Metadata and versions

Use human-readable YAML with descriptive names and explicit units. Records cover
software identity, name, description, platform, cover images, runtime image,
installation location, required mounts, default launch settings and estimated
CPU, RAM, VRAM and storage use. Distinguish the software platform from its runtime
environment, such as Windows software running through Wine on Linux.

One admin-controlled software version covers all related properties. Only an
explicit admin action creates a version; edits never create versions
automatically. Keep one active version per software, without channels or
user-selectable historical releases. Checksums verify content without introducing
independent artifact versions.

Admins may edit the current version and accept the resulting reproducibility,
stale-metadata and rollback risks. Published files are immutable to sessions;
admins must arrange idle periods before replacing files or switching versions.
Stage and verify imports before publishing them.

Provide one default launch/resource profile per software. Nodes may override
supported settings for testing or different service levels. Placement uses a
resource budget appropriate to the effective profile; estimates are not resource
enforcement guarantees.

## Admin web interface

Bundle a standalone admin web UI and API in the repository service image. Serve
the compiled React UI from the same service and reuse `@kumori/ui` and Cirrus.
The UI works without `front-desk`, which remains the player-facing library and
launch interface. Other modules consume catalog and launch metadata through the
repository API.

Keep the initial interface focused on:

- Software library: add definitions, edit metadata and artwork, reference runtime
  images, explicitly create versions and remove entries.
- Software details: edit launch/resource defaults, inspect mounts and build/setup
  instructions, and verify or publish installed files.
- Storage and operations: inspect capacity, share configuration, import and
  verification progress, and actionable failures.

The main workflow is to add a definition, build its runtime image using the
documented terminal commands, enter the image reference, select an installation
from a configured server-side import directory, verify it and publish it.
Distinguish server-accessible paths from files on the admin's own computer.
Browser uploads of game installations and browser-triggered image builds are
deferred.

Provide labeled metadata forms with YAML import/export. Both paths validate and
update the same authoritative record; saving edits never creates a version.
Session controls, player-data management and node controls stay with their owning
modules.

## Storage and deployment

Package the repository service as a Docker image and provide a Compose deployment
with an NFS server exposing a shared named volume. Use one authoritative software
storage root per deployment. Keep import staging outside the published export.
Nodes access published installations read-only over the LAN.

Use the existing Cyberpunk model: mount the installation read-only and direct
saves, settings, Wine prefixes and caches into separate writable player storage.
Make small launcher/configuration adjustments where needed. Defer software that
requires substantial changes to support a read-only installation.

In managed deployments, player storage lives on an NFS share managed by
`node-plexus`. Configure Docker-managed NFS volumes instead of manual host mounts.
Mount only the relevant user's software directory. Nodes access the same stored
files directly, so no node-to-node synchronization is needed. Allow one active
session per user per software. Backups remain separate from shared access.
Standalone deployments use local Docker named volumes for player data.

Cyberpunk's container paths remain:

| Path                               | Access and source                                                          |
| ---------------------------------- | -------------------------------------------------------------------------- |
| `/opt/cyberpunk2077`               | Read-only repository installation.                                         |
| `/home/player/.wine-cyberpunk2077` | Writable player storage, including Wine state, saves, settings and caches. |

Block new launches when required storage is unavailable. Storage must remain
reachable during sessions; automatic failover and session recovery are deferred.
Docker supports [NFS volumes through its built-in local driver](https://docs.docker.com/engine/storage/volumes/#create-a-service-which-creates-an-nfs-volume).

## Administration and limits

Admins supply ready-to-run installed directories. Storefront downloads, account
management, installers, automatic patching, mod management, OverlayFS, replication,
node-local software caches and automatic cleanup are outside this iteration.

Admins may delete resources without repository queries to node agents or
`node-plexus` for usage. They are responsible for ensuring resources are idle;
deleting an active installation can break sessions. Software removal never
implicitly removes player data.

## First implementation and acceptance

Start with Cyberpunk: import and verify its installation, describe its runtime and
mounts in metadata, publish it through Compose/NFS, and launch with separate player
storage. Reuse an existing image registry if distribution is needed.

Implementation order:

1. Migrate the Cyberpunk runtime definition, required image dependencies and build
   guide. Prove read-only software and writable player NFS volumes with a small
   Compose storage prototype, then sequential launches on two nodes. A test user
   export can stand in for the future plexus-managed share.
2. Define the YAML record and validation using that working example.
3. Implement catalog persistence, import/verification/publication operations and
   their API, with clear progress and failure states.
4. Connect the admin web UI to those operations and package the service image.

Before accepting the storage model, verify:

- Runtime images can be built from tracked definitions and documented
  prerequisites without game payloads or private deployment configuration.
- The chosen NFS server image works with the deployment host and named volume.
- Game files reject writes while player data remains writable and isolated.
- Wine initializes and runs with an NFS-backed prefix, including ownership,
  permissions, symlinks, locking, saves and settings.
- Container recreation and sequential launches on two nodes retain player data.
- Concurrent use of the same player/software state is prevented, and unavailable
  storage blocks launches.

Existing Cyberpunk checks covered a local player volume, startup and menus.
Network-backed player storage and full gameplay remain unverified. Metadata/API
schemas, backend implementation language, admin authentication and the NFS server
image remain implementation choices.
