# Work

## Shared web interfaces

- Use the selected Fold cloud symbol and unchanged DynaPuff wordmark for shared branding.

- Retain the general landing page at `/` and the gaming-focused variant at `/gaming/` until a direction is selected. Both use Cirrus/shared components; the streaming UI remains separate.

- Use `@kumori/ui` in `web/packages/ui` and canonical Cirrus tokens for new React interfaces. The landing page is the first consumer; front-desk and streaming UI adoption remain deferred.
- Keep the landing pages local until deployment is requested. Resource previews are illustrative, and setup requires a separately running streaming agent.

## Repository consolidation

- Use TURN-relayed WebRTC exclusively in configuration B; keep telemetry optional.
- Configuration C uses the full managed stack: node-plexus, multiple managed nodes, shared user storage, proposed Swarm attachable lobby overlays, TURN-relayed WebRTC, and telemetry. Require the same on-premises LAN for node-plexus, managed nodes, and telemetry-server; use local connectivity for node management, node metrics, Swarm networking, and storage. Forward viewer/session metrics from front-desk through the existing plexus WSS connection for local export and collection.
- Keep configuration overviews in `docs/configurations/SUMMARY.md`; add deployment details and guides under `docs/configurations/<Config Letter>/` as they are written.
- Consolidate the three predecessor repositories into the modules described in README.md. Migration is in progress.
- In managed mode, route node-agent workload commands and node state exclusively through node-plexus. Nodes initiate outbound WebSocket connections to node-plexus, which connects outbound to front-desk.
- Build the future front-desk viewer directly on `@kumori/web-stream-client`; front-desk UI/WSS signaling and Cirrus adoption remain deferred.
- Keep streamer-agent signaling independent of node management: direct HTTP from web-stream-client or authenticated signaling through its outbound WebSocket to front-desk.

## Configuration C networking prototype

- Proposed: run one Swarm manager alongside node-plexus and use attachable overlays for ordinary Docker game containers. Kumori retains metrics-based placement and container lifecycle control; automatic game-session recovery is not required.
- Prototype deferred: validate cross-node game discovery, lobby isolation, GPU-backed launches, failure cleanup/reconciliation, and network overhead before adopting the design. See `docs/configurations/C/Design.md`.

## Planned remote desktop configuration

- Extend configuration A with a lightweight remote-desktop-only front desk for authentication, WSS signaling, and temporary TURN credentials, separate from the game-streaming front-desk. Deploy it with a TURN relay on a VPS; keep the configuration unlettered while planned.
