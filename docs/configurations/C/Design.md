# Configuration C design

## Proposed: Swarm for cross-node networking

The proposal uses a Docker Swarm overlay per lobby. Hosts join the same Swarm and the network uses `--attachable` so ordinary game containers can join. Kumori retains placement and lifecycle control. [Docker overlay documentation](https://docs.docker.com/engine/network/drivers/overlay/)

The front desk authorizes lobby membership. The plexus chooses nodes using Kumori metrics and coordinates lobby networks. Node agents attach containers to their assigned networks. Kumori must detect ended sessions and reconcile containers and networks. Automatic game-session recovery is outside scope.

Run one Swarm manager alongside the plexus. During a manager outage, existing containers can continue running, but network changes that need the manager must wait for restoration. This design has no manager failover. [Docker manager guidance](https://docs.docker.com/engine/swarm/admin_guide/#maintain-the-quorum-of-managers)

The front desk enrolls only the plexus as its execution authority. Player identity
and catalog ownership follow the [shared authority contract](../B/node-protocol.md);
worker registration and placement remain behind the plexus. The proposed
[plexus admin extension](plexus-admin.md) exposes operator worker management
through front-desk forwarding on that connection; it is not implemented and adds
no player-facing node APIs.

## Deployment and connections

```mermaid
flowchart TB
    Client["front-desk UI<br/>embedded web-stream-client"]
    subgraph VPS["VPS"]
        Desk["front-desk backend"]
        Relay["turn-relay"]
    end
    subgraph OnPremises["On-premises: local LAN"]
        Plexus["node-plexus"]
        SwarmManager["Single Swarm manager<br/>alongside node-plexus (proposed)"]
        Telemetry["telemetry-server<br/>Prometheus and Grafana"]
        Storage["Shared user storage"]
        subgraph Nodes["Multiple managed nodes"]
            NodeAgents["node-agent on each node"]
            Containers["Game containers<br/>one streamer-agent per container"]
        end
    end
    Client <-->|"HTTPS: authentication and signaling"| Desk
    Plexus -->|"Outbound WSS: workloads, cluster state and viewer telemetry"| Desk
    NodeAgents -->|"LAN WSS: workload commands and node state"| Plexus
    NodeAgents -->|"Starts and stops"| Containers
    Plexus -->|"Creates and removes lobby overlays"| SwarmManager
    Plexus -->|"Allocates storage and mounts"| Storage
    Containers <-->|"Saves and settings"| Storage
    Containers -->|"Outbound WSS: agent signaling"| Desk
    Client <-->|"Relayed WebRTC"| Relay
    Relay <-->|"Relayed WebRTC"| Containers
    NodeAgents -.->|"Node and workload metrics over LAN"| Telemetry
    Plexus -.->|"Viewer and session metrics over LAN"| Telemetry
```

## Local network requirement

The plexus, Swarm manager, managed nodes, and telemetry server must share one on-premises LAN. Use LAN addresses for node management and metrics. Allow the required Swarm ports between hosts. Overlay and storage traffic stay local. Cross-site, VPN, and tunneled cluster links are outside scope. [Overlay network requirements](https://docs.docker.com/engine/network/drivers/overlay/#requirements)

Viewer telemetry returns over the existing plexus WSS connection so local metrics endpoints need no exposure to the VPS.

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
