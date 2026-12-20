# Container repository

Build software runtime images, maintain a YAML catalog and publish externally
supplied installations over read-only NFS. The standalone LAN admin UI uses
Kumori Cirrus. Player data belongs to `node-plexus`; this module never manages it.
See [scope and boundaries](DESIGN.md) and the [API contract](server/README.md).

See the [runtime registry and coordinated cutover guide](docs/registry.md) for TLS, publishing, node credentials and migration.

## Run on a storage host

Use native Linux amd64 with Docker Engine/Compose, NFS client/server kernel
support, and a LAN address reachable by compute nodes. The NFS container needs
`SYS_ADMIN` and the supplied AppArmor setting. Load `nfs` and `nfsd` on the storage
host before startup if they are modules. Do not run alongside another NFS server
on the same published port. Compute nodes need NFS client support.

From this directory:

```sh
cp .env.example .env
# Edit .env with this host's LAN IPv4 address and the compute-node subnet.
mkdir -p secrets
umask 077
openssl rand -hex 24 > secrets/admin_password
openssl rand -hex 32 > secrets/catalog_token
# Provision registry TLS and htpasswd secrets as described in docs/registry.md.
docker compose up -d --build
```

Open `http://YOUR_LAN_ADDRESS:8090` and sign in with the password stored in
`secrets/admin_password`. Keep the deployment on your trusted LAN. One service
instance owns the catalog volume. Sessions expire after twelve hours and service
restarts require another login. The catalog token is for read-only integrations.

Compose stores installations, staging and service state in one named volume.
Only published software is NFS-exported. The read-only export maps client access
to UID/GID 1000, matching the runtime player and allowing private installation
directories to be mounted without root-squash traversal failures. Back up the whole volume separately;
shared access is not a backup. `docker compose down` retains it; adding `-v`
deletes the deployment's data.

## Add and publish software

1. Build the runtime images from the repository root:

   ```sh
   REGISTRY_HOST=registry.example.com:5443 PUBLISH_TAG=release-20261219 \
     bash container-repository/scripts/build-images.sh
   ```

2. Replace template runtime digests with the published values. Add software in the UI and import
   [Cyberpunk's definition](images/cyberpunk2077/software.yaml),
   [HoloCure's definition](images/holocure/software.yaml),
   [The Witcher 3's definition](images/witcher3/software.yaml),
   [Minecraft's definition](images/minecraft/software.yaml),
   [OpenArena's definition](images/openarena/software.yaml) or
   [Warcraft III's definition](images/wc3/software.yaml). Runtime build and
   game preparation instructions live with each image. Installations are supplied
   independently; this service does not download or install games.
3. Transfer a prepared installation into staging. From this module directory:

   ```sh
   tar -C /path/to/installed/game -cf - . |
     docker compose run --rm -T staging cyberpunk-prepared
   ```

   This helper uses Docker's volume API and publishes a staging name only after
   extraction completes. The source is preserved. Staging and publication must
   remain on the same named volume. Files must be readable by UID/GID 1000; the
   helper extracts them as that user. Do not edit a staged directory while it is
   being published.

4. Select the server staging directory in the UI, publish it, then make the
   published version active. Publication checks paths and moves staging into the
   published directory without another installation copy.

Cover and optional alternate artwork can use HTTPS URLs or uploaded PNG, JPEG,
GIF or WebP files (up to 5 MiB). The alternate image can hold disc art or another
secondary image. Clear its URL to remove it; saving artwork keeps the version name.
The [artwork guide](artwork/README.md) includes bundled alternate images and
source credits for all included games.

Only admin actions create versions. Editing a definition does not create one.
New named versions copy metadata without copying installations. Existing versions
and files remain until explicitly removed. Stop affected sessions before switching
versions, replacing files or deleting resources; repository operations do not
query active usage. Removal does not touch saves or other player data.

Publication checks directory boundaries, relative symlinks and file types. It
does not inspect game contents or guarantee completeness; prepare and test the
installation yourself. A small identity record marks publication. Unsafe paths or
special files fail without consuming staging. After an interrupted publication,
inspect the operation result before retrying: a completed move may have been recovered.

Existing deployed definitions lose retired `required_files` and `file_checksums`
fields on startup, and old installation manifests become identity-only records.
This preserves installations, version names and activation. Remove those fields
from older YAML templates before importing them.

## Node storage and acceptance

Consumers use Docker's `local` volume driver with `type=nfs`, `nfsvers=4.2`, the
advertised server/export path and read-only access. Mount the software volume at
the definition's software path. Mount only that user's writable directory from
the separate plexus-managed share at the player path. Use `volume-nocopy` so
Docker does not seed a shared volume from image contents.

Use the isolated synthetic test from the repository root:

```sh
bash container-repository/scripts/test-storage.sh
bash container-repository/scripts/test-service.sh
```

It creates and removes its own test containers/volumes, uses loopback TCP port
22049, and checks read-only software, player writes, symlinks, locking and
container recreation. The service test also checks the packaged UI/API, staging
helper, publication and production export on loopback ports 18090 and 24049. The writable player export is test-only.

For a real Cyberpunk run, prepare a published software export and a player-owned
UID/GID 1000 directory on the user share. From each native Linux launch node:

```sh
AGENT_BIND_ADDRESS=0.0.0.0 \
  bash container-repository/scripts/run-cyberpunk-test.sh \
  SOFTWARE_SERVER /cyberpunk2077/initial PLAYER_SERVER /users/PLAYER/cyberpunk2077 \
  --device nvidia.com/gpu=all
```

For AMD, replace the NVIDIA CDI option with the appropriate DRM devices and
supplementary device groups. The helper adds the local DRM device groups for
either GPU vendor; explicitly supply them if launching against a remote Docker
engine. Connect the existing browser viewer to the node's
direct agent endpoint. Stop the session before running the same user/software on
another node. Verify saves, settings, audio/input and gameplay on both nodes.
`SOFTWARE_NFS_PORT`, `PLAYER_NFS_PORT`, `AGENT_PORT`, `DISPLAY_WIDTH`,
`DISPLAY_HEIGHT` and `DISPLAY_FPS` override test defaults.

Node placement, resource enforcement, per-user session exclusion and unavailable
mount handling belong to future node management. The repository catalog omits
active versions with missing installations; it cannot check a compute
node's mount or GPU readiness.

## Develop and verify

Use Go 1.27.4 and Node.js 24+. From this directory:

```sh
go test -race ./...
go vet ./...
npm ci
npm run build
npx playwright install chromium
npm run test:browser
npm run format:check
```

Browser tests start an isolated backend with synthetic files and write ignored
screenshots to `playwright-output/`. Set `KUMORI_BROWSER_PATH` to use an installed
Chrome/Chromium binary. No game payload is used in automated tests.

For local development set `REPOSITORY_STORAGE_ROOT` to an ignored `.local/`
directory, `REPOSITORY_ADMIN_PASSWORD_FILE` and `REPOSITORY_CATALOG_TOKEN_FILE` to
your secret files, and `REPOSITORY_LISTEN_ADDRESS=127.0.0.1:8090`. Run
`go run ./server` and, separately, `npm run dev`. Vite forwards API calls to the
local Go service. The backend's default UI directory is `ui/dist`.
