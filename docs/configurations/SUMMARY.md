# Configurations

This file summarizes the available configurations. Deployment details and guides
will live in a subfolder named after each configuration's letter, such as `A/`.

[Draw a table below with two columns: Configuration name hyperlined to section header, and short description. Keep this instruction here, I'll manually remove it]

| Configuration | Description |
| --- | --- |
| [A: Direct streaming](#a-direct-streaming) | Direct browser-to-agent streaming over a trusted LAN or VPN, without relays or authentication. |
| [B: Front desk + Single node](#b-front-desk--single-node) | Multi-user game streaming on one standalone node, with authentication, game launch controls, TURN-relayed WebRTC, and optional telemetry. |
| [C: Front desk + Node plexus + Multiple nodes](#c-front-desk--node-plexus--multiple-nodes) | The full managed stack, with multi-node workload placement, shared storage, cross-node networking, TURN-relayed streaming, and telemetry. |
| [Planned: Lightweight remote desktop streaming](#planned-lightweight-remote-desktop-streaming) | Direct streaming extended with a simple remote desktop front desk for authentication and WSS signaling, plus a TURN relay. |

## A: Direct streaming

This is the simplest configuration. `web-stream-client` runs in the viewer's
browser and connects directly to `streamer-agent` on a computer or in
a container. Suitable for use in a trusted LAN or over VPN.

```mermaid
flowchart LR
    Client["web-stream-client"] -->|"HTTP signaling"| Agent["streamer-agent"]
    Agent -->|"WebRTC video and audio"| Client
    Client -->|"WebRTC input"| Agent
```

The user enters the agent's address to connect. The web client is hosted
separately, and both HTTP signaling and WebRTC must be directly reachable.
No other Kumori modules are required, therefore there are no relays nor authentication.

## B: Front desk + Single node

This is the minimum configuration for multi-user game streaming, with separate
game containers on one node. `front-desk` provides authentication, the game
library, and launch controls, with an embedded `web-stream-client` viewer. A
single `node-agent` runs in standalone mode, starting and stopping game containers
and maintaining each user's saves and settings. Each container includes its own
`streamer-agent`.

```mermaid
flowchart TB
    Client["front-desk UI<br/>embedded web-stream-client"]
    subgraph VPS["VPS"]
        Desk["front-desk backend"]
        Relay["turn-relay"]
    end
    subgraph OnPremises["On-premises: single node"]
        NodeAgent["node-agent (standalone)"]
        Containers["Game containers<br/>one streamer-agent per container"]
    end
    Client <-->|"HTTPS: authentication and signaling"| Desk
    NodeAgent -->|"Outbound WSS: workload commands and state"| Desk
    NodeAgent -->|"Starts and stops"| Containers
    Containers -->|"Outbound WSS: agent signaling"| Desk
    Client <-->|"Relayed WebRTC"| Relay
    Relay <-->|"Relayed WebRTC"| Containers
```

The user signs in and launches an available game. `front-desk` authorizes the
request and sends it to `node-agent`, which starts the container using the game
image manifest maintained in `images`. The container's streaming agent connects
outbound to `front-desk` for signaling. `front-desk` also issues temporary TURN
credentials. Video, audio, and input travel over WebRTC exclusively through
`turn-relay`, allowing the node to operate behind NAT
or CGNAT without inbound port forwarding. No `node-plexus` is required.

Optionally add `telemetry-server` for Prometheus metrics and Grafana dashboards
covering node health, workloads, and streaming performance.

## C: Front desk + Node plexus + Multiple nodes

The full stack extends configuration B with `node-plexus` and multiple managed
nodes. `front-desk` handles user access, the game library, and lobbies, while
`node-plexus` selects nodes for workloads, coordinates cross-node lobby networks
using proposed Swarm attachable overlays, and manages shared user storage and
network mounts. Each node's `node-agent` executes local workload commands and
reports its health and state exclusively through `node-plexus`.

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

When a user launches a game, `front-desk` authorizes the request and sends it to
`node-plexus`. The plexus selects a node and passes the command and shared-storage
mounts to its `node-agent`, using the game manifest maintained in `images`.
Node agents initiate connections to the plexus over the local LAN. The plexus
maintains the cluster's outbound connection to `front-desk`. Streaming agents connect directly
to `front-desk` for signaling, independently of node management. `front-desk`
issues temporary TURN credentials; video, audio, and input travel exclusively
through `turn-relay`, supporting hosts behind NAT or CGNAT without inbound
internet port forwarding.

This configuration includes `telemetry-server` for node, workload, and streaming
metrics. `node-plexus`, managed nodes, and `telemetry-server` must share an
on-premises LAN. Node management, Swarm networking, and node metrics collection
use local LAN connectivity. `front-desk` forwards viewer and session telemetry
over the existing plexus WSS connection, and the plexus exports it locally for
`telemetry-server`. Shared storage is also reached over the local network.

The proposed networking design uses a single Swarm manager alongside
`node-plexus`, with ordinary game containers attached to Swarm overlay networks.
Kumori retains metrics-based placement and container lifecycle control; automatic
game-session recovery is not required. Cross-node lobby discovery and isolation
still need a prototype. See [C's networking design](C/Design.md) for the decision
and deferred checks.

## Planned: Lightweight remote desktop streaming

A planned lightweight extension of configuration A for remote desktop access
over the internet. Adds `turn-relay` and a simpler, remote-desktop-only front desk
for authentication and WSS signaling, separate from the game-streaming
`front-desk`.

```mermaid
flowchart TB
    Client["web-stream-client"]
    subgraph OnPremises["On-premise"]
        Agent["streamer-agent"]
    end
    subgraph VPS["VPS"]
        Desk["Remote desktop front desk (planned)"]
        Relay["turn-relay"]
    end
    Client <-->|"HTTPS authentication / WSS signaling"| Desk
    Agent -->|"Outbound WSS signaling"| Desk
    Client <-->|"Relayed WebRTC"| Relay
    Relay <-->|"Relayed WebRTC"| Agent
    Client <-.->|"Direct WebRTC when permitted"| Agent
```

The agent connects outbound to the VPS, supporting hosts behind NAT or CGNAT
without inbound port forwarding. The remote desktop front desk authorizes access,
forwards signaling, and issues temporary TURN credentials. Video, audio, and input
travel directly over WebRTC or through the relay when needed or configured.
Computers and containers are started manually; no node management is required.
