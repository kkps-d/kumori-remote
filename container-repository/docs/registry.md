# Runtime registry and coordinated cutover

The repository Compose deployment includes persistent Distribution storage and a
TLS nginx gateway. Use the same deployment on a shared storage server or the
standalone execution machine; no plexus is required. Installation files stay on
read-only NFS. The registry volume contains only runtime image layers/manifests.

## Provision and publish

Set `REPOSITORY_LAN_ADDRESS`, `REPOSITORY_LAN_SUBNET` and the existing repository
secrets. Provision a certificate with the registry DNS name in its SAN, its
private key, and two bcrypt htpasswd files outside the checkout. Set
`REGISTRY_CERTIFICATE`, `REGISTRY_KEY`, `REGISTRY_READERS`, and
`REGISTRY_PUBLISHERS` to their paths. Readers contains node accounts and the
publisher; publishers contains only publisher accounts. Generate entries with
`htpasswd -B`, using its interactive password prompt. Give every node a separate
read credential. The gateway accepts GET/HEAD with readers and every other method
with publishers. The backend has no host port; keep the Compose network private.
The default TLS port is 5443. Back up `registry-data` alongside repository state;
image deletion is disabled. Restrict access to the configured node network.

For a private CA, install its certificate in the system trust store on the
publisher and each node, and in Docker's `/etc/docker/certs.d/HOST:PORT/ca.crt`.
Restart Docker before the maintenance window, then restart the agent after
installing trust. Do this even for a registry on the same machine. Never configure
an insecure registry. The agent verifies HTTPS using system trust and refuses
redirects. Docker uses its own daemon trust configuration.

Log in using the publisher account and a private `DOCKER_CONFIG` (`docker login
HOST:PORT`, with the interactive password prompt). Run from the checkout:

```sh
REGISTRY_HOST=registry.example.com:5443 PUBLISH_TAG=release-20261219 \
  DIGEST_MAPPING=/private/runtime-digests.json bash container-repository/scripts/build-images.sh
```

The script builds Linux amd64 images, pushes all six game runtimes, and writes
verified repository digests. It refuses an existing mapping file. Templates in
`images/*/software.yaml` contain synthetic example digests; replace them with
published digests before importing. A tag identifies a publication, never a
launch target. Retain published manifests for every catalog and historical
workload version during migration.

A node needs `registry_host` (exact DNS host and port) and a private
`registry_credentials_file` containing `{"username":"node","password":"..."}`.
These credentials are separate from the catalog token. The agent scopes requests
and its temporary Docker auth configuration to that host. It removes temporary
Docker credentials when the pull exits. Catalog synchronization fetches no layers.
Every new launch performs an authenticated manifest HEAD with a ten-second bound,
even when cached. A missing image enters Preparing, shares a pull by digest, and
automatically starts after verification. Stop cancels its waiter; the last waiter
cancels the pull. Restart resumes preparation within the persisted original
deadline. The 180-second startup timer begins after preparation, whose default
limit is 3600 seconds. Cached images go directly to Starting. Outages, denied
access, and missing manifests reject new Play; existing games and Stop continue.

## Copy-only migration rehearsal

Pause new launches, drain all workloads through normal Stop, and stop services
before taking the final backups. Preserve old binaries, local images, complete
repository and node state, Front Desk SQLite state/configuration, and registry
storage. Player volumes, account player IDs, node ID and state ID must stay intact.
There is no tag compatibility mode.

Review runtime-digests.json against game versions and build inputs. Create a
separate JSON object keyed by `software_id@software_version`, with one published
`HOST/REPOSITORY@sha256:DIGEST` per version. Never infer versions from ambiguous
local tags. Include historical versions retained in node workload history.

Build the repository tool, then operate only on backup copies:

```sh
cd container-repository
go build -o /tmp/kumori-repository ./server
/tmp/kumori-repository migrate-catalog /backup/catalog.yaml /private/version-digests.json /review/catalog.yaml registry.example.com:5443
/tmp/kumori-repository migrate-node-state /backup/state.json /private/version-digests.json /review/state.json registry.example.com:5443
```

The commands validate mappings, reject incomplete or untrusted digests and active
node workloads, and exclusively create new files with mode 0600. They do not
start services, contact infrastructure, activate software, move installations, or
change player storage. Catalog validation includes the full software schema,
unique versions and active-version consistency. Inspect the copies and retain
backups unchanged. Install the reviewed copies only during the coordinated
cutover; include node state because historical workload definitions also carry
image references. Front Desk public catalog revisions update on agent sync.

## Acceptance and rollback

Use isolated Compose projects, disposable Docker engines and copied catalog/state
for a rehearsal. Use synthetic player data. On both shared-server and same-host
layouts, verify a clean node can pull the selected digest using node credentials;
with those same credentials, pushing a throwaway tag must return 401. Verify the
publisher can push. Never use a production engine for this test.

Check catalog sync downloads no images; first Play shows Preparing then Running;
a cached relaunch shows Starting and still issues a manifest check; a newer game
version pulls its mapped digest. Check two concurrent users share a download,
Stop one leaves the other preparing, Stop all cancels the pull, and restarting
the agent resumes within the original timeout. Test registry offline, denied
credentials, missing manifest, insufficient disk, preparation timeout and recovery.
Existing running games and local Stop must remain usable during a registry outage.
Verify retained settings load after recreation. Reopen launches only after first
launch, cached relaunch, Stop, and standalone controls pass.

If acceptance fails, stop test workloads, stop the new services, and restore the
previous binaries plus their matching repository, node and Front Desk state and
configuration together. Retain the registry volume for diagnosis. Start the old
release and verify its previous local-image path before reopening launches.
Do not restore or replace player volumes as part of software rollback.

Automated tests rehearse catalog conversion, exclusive outputs, unchanged source
backups, drained state and retained identities, plus authenticated TLS manifest
checks and asynchronous lifecycle behavior. Real Docker credential permissions,
NFS save loading, GPU gameplay and the two deployment layouts require the isolated
engine acceptance above; automated fakes do not establish those results.
