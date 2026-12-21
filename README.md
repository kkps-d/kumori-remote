<img src="web/aesthetics/brand/readme-banner.svg" alt="Kumori — Crest cloud and wordmark above two intertwined waves" width="100%">

<br>
Stream containerized apps, games, or entire desktops to a browser. Kumori is a self-hostable platform with support for Ubuntu GNOME and Windows 11 hosts.

<br>
<br>  

> _Jippity, make me a cloud game streaming platform. Make no mistakes._  
> <small>Disclaimer: AI was used extensively for this project, namely ChatGPT 6.1 Sol, but most of the architectural and questionable decisions is still proudly human.</small>

# kumori-remote

[Deployment configurations](docs/configurations/SUMMARY.md) · [Streaming agent](streamer-agent/README.md) · [Browser client](web-stream-client/README.md) · [Web & design system](web/README.md)

**Migration in progress.** This repository brings together three predecessor projects. The overview below describes the target architecture; see each module's documentation for its current implementation and setup.

## How it connects

Kumori streams video and audio over WebRTC and sends client input back to the host. On-premises hosts can sit behind NAT or CGNAT without inbound port forwarding: streaming agents establish outbound WebSocket connections to a publicly reachable `front-desk` for signaling. TURN relays carry media and input when direct connections are unavailable or relay-only connections are configured.

Node management runs in two modes:

- **Standalone:** `node-agent` connects outbound to `front-desk` and manages workloads and user data on its host.
- **Managed:** node agents connect outbound to `node-plexus`, which maintains the cluster's outbound connection to `front-desk` and coordinates workloads and shared user data across nodes.

The streaming agent's signaling connection to `front-desk` is independent of node management in both modes. It also supports direct HTTP signaling from `web-stream-client`.

See the [configuration summary](docs/configurations/SUMMARY.md) for deployment options and module ownership.

## Modules

| Module                                                   | Responsibility                                                                                                                                                                                                                              |
| -------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| [`streamer-agent`](streamer-agent/README.md)             | Rust capture, encoding, video/audio streaming, and client input over WebRTC. Runs in app/game containers or on Ubuntu GNOME and Windows hosts.                                                                                              |
| [`web-stream-client`](web-stream-client/README.md)       | A headless TypeScript browser client and a React viewer for receiving streams and sending input.                                                                                                                                            |
| [`node-agent`](node-agent/README.md)                     | Go host agent for health and resource reporting, Docker workloads, and local user data in standalone mode. Managed nodes receive commands and report state exclusively through `node-plexus`.                                               |
| [`container-repository`](container-repository/README.md) | Runtime image definitions, a YAML software catalog, LAN admin UI, and read-only installation storage and NFS shares.                                                                                                                        |
| `node-plexus`                                            | Go cluster manager for node discovery/enrollment, workload placement, shared user data, network mounts, and cross-node VXLAN networking. Forwards workload requests and node state between the cluster and `front-desk`.                    |
| [`front-desk`](front-desk/README.md)                     | React/Go application for authentication, resource and session authorization, signaling, temporary TURN credentials, workload requests, and lobbies. Supplies user identity for persistent data and uses node virtual networks for LAN play. |
| `telemetry-server`                                       | Prometheus and Grafana deployment for metrics from nodes through `node-agent` and web clients through `front-desk`.                                                                                                                         |
| `turn-relay`                                             | coturn deployment for relaying WebRTC video, audio, and input. Sessions and temporary credentials are authorized by `front-desk`.                                                                                                           |

<br>
___

_**Note:**
Kumori supersedes `kkps-d/web-remote-desktop`, `kkps-d/containerz`, and `kkps-d/game-stream-service`._
