# Configurations

[Draw a table below with two columns: Configuration name hyperlined to section header, and short description. Keep this instruction here, I'll manually remove it]

| Configuration                                                                              | Status                 | Deployment                                                        |
| ------------------------------------------------------------------------------------------ | ---------------------- | ----------------------------------------------------------------- |
| [A: Direct streaming](#a-direct-streaming)                                                 | Protocol implemented   | One viewer connects directly to an agent on a trusted LAN or VPN. |
| [B: Front desk + Single node](#b-front-desk--single-node)                                  | Local node implemented | One standalone node hosts games for multiple users.               |
| [C: Front desk + Node plexus + Multiple nodes](#c-front-desk--node-plexus--multiple-nodes) | Planned                | Managed nodes share storage and lobby networks.                   |
| [Lightweight remote desktop](#planned-lightweight-remote-desktop-streaming)                | Planned, unlettered    | Internet access to a manually started desktop or container.       |

## A: Direct streaming

Host the browser viewer separately. It must reach the agent directly for both HTTP signaling and WebRTC. A provides no authentication or relay. Start with the [deployment guides](A/README.md); client implementers can use the [direct protocol](A/protocol.md).

## B: Front desk + Single node

`front-desk` authenticates users, provides the game library and embedded viewer, authorizes launches, and issues temporary TURN credentials. The standalone `node-agent` starts and stops containers using the software catalog in [`container-repository`](../../container-repository/README.md) and maintains each user's saves and settings. Each container runs its own `streamer-agent`.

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

Both the node and its streaming agents connect outbound to the VPS, so the host can run behind NAT or CGNAT without inbound port forwarding. All WebRTC video, audio, and input must pass through `turn-relay`. Current node health and resource reporting are part of node management. Historical metrics and detailed stream telemetry are optional.

The [lifecycle contract](B/README.md) defines workload ownership, state, storage,
launch/stop behavior and recovery. Implementation is tracked in [WORK.md](../../WORK.md#configuration-b).

## C: Front desk + Node plexus + Multiple nodes

C retains B's outbound stream signaling and TURN-only WebRTC. Software installations come from the container repository's read-only share; `node-plexus` owns the separate writable user-data share. Managed nodes receive workload commands and report state exclusively through `node-plexus`, which coordinates placement, shared storage, and lobby networking. The plexus, nodes, and telemetry server share an on-premises LAN. See [C’s topology and proposed Swarm prototype](C/Design.md).

## Planned: Lightweight remote desktop streaming

The operator starts the host or container manually. The agent connects outbound to a dedicated remote-desktop front desk on the VPS for authentication and WSS signaling. The front desk issues temporary TURN credentials. WebRTC can connect directly when permitted or use the relay when needed or configured.
