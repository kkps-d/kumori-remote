# Work

## Repository consolidation

- Consolidate the three predecessor repositories into the modules described in README.md. Migration is in progress.
- In managed mode, route node-agent workload commands and node state exclusively through node-plexus. Nodes initiate outbound WebSocket connections to node-plexus, which connects outbound to front-desk.
- Build the future front-desk viewer directly on `@kumori/web-stream-client`; front-desk UI/WSS signaling and Cloudlight adoption remain deferred.
- Keep streamer-agent signaling independent of node management: direct HTTP from web-stream-client or authenticated signaling through its outbound WebSocket to front-desk.
