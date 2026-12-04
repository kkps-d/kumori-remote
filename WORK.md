# Work

## Shared web interfaces

- Use the selected Fold cloud symbol and unchanged DynaPuff wordmark for shared branding.

- Retain the general landing page at `/` and the gaming-focused variant at `/gaming/` until a direction is selected. Both use Cirrus/shared components; the streaming UI remains separate.

- Use `@kumori/ui` in `web/packages/ui` and canonical Cirrus tokens for new React interfaces. The landing page is the first consumer; front-desk and streaming UI adoption remain deferred.
- Keep the landing pages local until deployment is requested. Resource previews are illustrative, and setup requires a separately running streaming agent.

## Repository consolidation

- Use TURN-relayed WebRTC exclusively in configuration B; keep telemetry optional.
- Keep configuration overviews in `docs/configurations/SUMMARY.md`; add deployment details and guides under `docs/configurations/<Config Letter>/` as they are written.
- Consolidate the three predecessor repositories into the modules described in README.md. Migration is in progress.
- In managed mode, route node-agent workload commands and node state exclusively through node-plexus. Nodes initiate outbound WebSocket connections to node-plexus, which connects outbound to front-desk.
- Build the future front-desk viewer directly on `@kumori/web-stream-client`; front-desk UI/WSS signaling and Cirrus adoption remain deferred.
- Keep streamer-agent signaling independent of node management: direct HTTP from web-stream-client or authenticated signaling through its outbound WebSocket to front-desk.

## Planned remote desktop configuration

- Extend configuration A with a lightweight remote-desktop-only front desk for authentication, WSS signaling, and temporary TURN credentials, separate from the game-streaming front-desk. Deploy it with a TURN relay on a VPS; keep the configuration unlettered while planned.
