# kumori-remote - Stream containerized apps, games or computers to a web based interface

`kumori-remote` is a self-hostable platform that can be set up to stream containerized apps and games, or entire desktops from physical computers (Ubuntu GNOME and Windows 11 currently supported).

Kumori supports streaming from on-premises hosts behind NAT or CGNAT without requiring inbound port forwarding on those hosts. Streaming agents establish outbound WebSocket connections to a publicly reachable `front-desk` for signaling, while TURN relays provide a WebRTC path when direct connections are unavailable or relay-only connections are configured. In managed mode, node agents connect outbound to `node-plexus`, which maintains the cluster's outbound connection to `front-desk`.

This README describes the target architecture for consolidating the three predecessor repositories describe towards the end of the document; migration is in progress.

This project consists of multiple modules, which can be deployed in a variety of configurations, which are documented in the [configuration summary](docs/configurations/SUMMARY.md).

Below is an overview of the mulitple modules this repository has. Each module has their own README.md containing build, deployment and development environment setup instructions. 

## 1. `streamer-agent`
A [Rust program](streamer-agent/README.md) that captures, encodes, and streams video and audio, and receives client input over WebRTC. Supports direct HTTP signaling from `web-stream-client` or an outbound WebSocket connection to `front-desk` for authenticated signaling behind a NAT. Its signaling connection to `front-desk` is independent of node management in both standalone and managed modes. Runs inside our app/game containers or on Ubuntu GNOME and Windows hosts.

## 2. `web-stream-client`
Two npm packages: a headless TypeScript browser client that receives video/audio from `streamer-agent` and sends input over WebRTC, and a full React viewer that uses it. See [web-stream-client](web-stream-client/README.md) for setup and package boundaries.

## 3. `node-agent`
A Go program that is installed to a node - a physical machine. This agent monitors and reports the node's health and available resources, and orchestrates docker containers running on the node. In standalone mode, it connects outbound to `front-desk`. In managed mode, it connects outbound to `node-plexus` and receives all workload commands and reports node state exclusively through that connection. This module also manages user data based on the identity provided by the `front-desk` in standalone mode.

## 4. `images`
A collection of Docker definitions (Dockerfiles) and patches for specific games, and the layers the games are built on. Maintains the game image manifest and its schema, which the `node-agent` can pull directly in standalone mode, or through the `node-plexus` in managed mode.

## 5. `node-plexus`
A Go program that manages nodes. `node-agent`s are discovered and/or enrolled to this module. It maintains the cluster's outbound WebSocket connection to `front-desk`, receives workload requests, and forwards node state. This module manages and monitors each node via their `node-agent`s and manages cross node workloads such as selecting nodes to create containers in, managing cross node virtual networking with VXLAN, and allocating network mounts. This module also manages user data based on the identity provided by the `front-desk` in managed mode using shared storage across the nodes instead of having the `node-agent` do it.

## 6. `front-desk`
A React/Go full-stack application that authenticates the user, authorizes them to determine resources/games available to them, authorizes streaming sessions, forwards signaling between web-stream-client and streamer-agent, and issues temporary TURN credentials, and deploys user workloads through `node-plexus` in managed mode or directly through `node-agent` in standalone mode. The `front-desk` provides the user's identity so `node-agent` or `node-plexus` can manage user persistent data (saves, settings, etc.), and also manages lobbies (which utilize virtual networks on the `node-plexus` or `node-agent` to network containers together for LAN play)

## 7. `telemetry-server`
A Docker Compose that consists of Prometheus and Grafana that ingests data from all nodes via the `node-agent` and all web clients via the `front-desk`, and provides a queryable interface and dashboard for this ingested data.

## 8. `turn-relay`
A Docker Compose deployment of coturn that relays WebRTC video, audio, and input between `web-stream-client` and `streamer-agent` when direct connections are unavailable or relay-only connections are configured. `front-desk` authorizes sessions and issues temporary TURN credentials.

## Web presentation

[`web`](web/README.md) contains the [React landing pages](web/landing/README.md), [shared Base UI library](web/packages/ui/README.md), and canonical [Cirrus design system](web/aesthetics/README.md). Its package files, dependencies, and tooling live inside `web/`. Run `npm --prefix web run dev` from the repository root; the streaming client retains its separate workspace.

<small>
Note: This repository supersedes the following repos:

\- kkps-d/web-remote-desktop  
\- kkps-d/containerz  
\- kkps-d/game-stream-service  
</small>
