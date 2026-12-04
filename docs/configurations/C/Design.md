# Configuration C design

## Proposed: Swarm for cross-node networking

Status: proposed; prototype deferred. Cross-node game discovery and lobby
isolation have not been validated.

Use Docker Swarm attachable overlay networks for lobby connectivity across
nodes. Begin with one Swarm manager on the same host as `node-plexus`, accepting
that network management depends on that manager being available.

Docker supports attaching ordinary containers to overlay networks when their
hosts belong to the same Swarm and the network is created with `--attachable`.
This lets Kumori use Docker's distributed networking while retaining its own
workload placement and lifecycle control.
[Docker overlay documentation](https://docs.docker.com/engine/network/drivers/overlay/)

## Responsibilities

| Component | Responsibility |
| --- | --- |
| `front-desk` | Authorize users and lobby membership; send workload requests to `node-plexus`. |
| `node-plexus` | Select nodes using Kumori's metrics, coordinate lobby overlay creation and removal through the Swarm manager, allocate shared-storage mounts, and export viewer/session telemetry received from front-desk for local collection. |
| `node-agent` | Create and stop ordinary Docker containers on its node, attach them to the assigned lobby networks, and report workload state through `node-plexus`. |
| Docker Swarm | Maintain Swarm membership and attachable overlay networking across participating Docker hosts. |
| `telemetry-server` | Run on the cluster's local LAN and collect node/workload metrics from node agents and viewer/session metrics from node-plexus. |

Game containers remain ordinary containers rather than Swarm services. Swarm
does not schedule or recover them. Automatic game-session recovery is not a
requirement; Kumori still needs to detect ended or failed sessions and reconcile
container and network state.

Streaming-agent signaling remains independent of this arrangement. Each
`streamer-agent` connects outbound to `front-desk`, and WebRTC traffic uses
`turn-relay`. Shared storage remains a separate responsibility.

## Local network requirement

`node-plexus`, the Swarm manager, all managed nodes, and `telemetry-server` must
be on the same on-premises LAN. Use LAN addresses for node-agent connections to
the plexus and for node metrics endpoints. Swarm control, overlay traffic, and
shared-storage access also use the local network. Cross-site, VPN, and tunneled
cluster or node-metrics connections are outside configuration C's scope.

`front-desk` and `turn-relay` remain on the VPS. The plexus maintains its outbound
WSS connection to `front-desk`; viewer and session telemetry returns over that
connection and is exported by the plexus for local Prometheus collection. Node
metrics are collected directly over the LAN. Local telemetry endpoints do not
need to be reachable from the VPS.

## Operational trade-offs

Swarm replaces custom coordination of cross-host overlay networking with a
manager and persistent cluster state to operate. One manager keeps the initial
deployment small but provides no manager failover. If it becomes unavailable,
existing containers can continue running, while network changes that require
the manager must wait for its return. Manager restoration and network-state
reconciliation remain necessary even without game-session recovery.
[Docker manager documentation](https://docs.docker.com/engine/swarm/admin_guide/#maintain-the-quorum-of-managers)

Participating hosts must allow Swarm control and overlay traffic over the local
LAN. The outbound signaling and TURN paths still provide internet streaming.
[Overlay network requirements](https://docs.docker.com/engine/network/drivers/overlay/#requirements)

## Deferred prototype

- Run game containers on two nodes on the same LAN using the existing NVIDIA/AMD
  device setup and an attachable lobby overlay, with placement controlled by Kumori.
- Verify local node-agent management and node metrics collection, plus delivery
  of viewer/session telemetry through the existing plexus WSS connection.
- Verify actual game discovery and joining across nodes, including the
  broadcast or multicast behavior each supported game needs.
- Verify that separate lobbies are isolated and leaving a lobby removes access.
- Exercise container exits, node disconnects, manager outages, and reconnection;
  check cleanup and reconciliation without automatic game recovery.
- Measure game-network latency and overhead, including encrypted overlays if
  encryption is enabled.

Adopt the proposal after these checks demonstrate the required behavior. If
discovery or isolation requires substantial workarounds, reconsider managing
VXLAN directly before implementing the networking layer.
