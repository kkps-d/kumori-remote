# Configurations

This file summarizes the available configurations. Deployment details and guides
will live in a subfolder named after each configuration's letter, such as `A/`.

[Draw a table below with two columns: Configuration name hyperlined to section header, and short description. Keep this instruction here, I'll manually remove it]

| Configuration | Description |
| --- | --- |
| [A: Direct streaming](#a-direct-streaming) | Direct browser-to-agent streaming over a trusted LAN or VPN, without relays or authentication. |
| [B: Front desk + Single node](#b-front-desk--single-node) | Multi-user game streaming on one standalone node, with authentication, game launch controls, TURN-relayed WebRTC, and optional telemetry. |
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
