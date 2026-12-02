# Work

## Repository consolidation

- Consolidate the three predecessor repositories into the modules described in README.md. Migration is in progress.
- In managed mode, route node-agent workload commands and node state exclusively through node-plexus. Nodes initiate outbound WebSocket connections to node-plexus, which connects outbound to front-desk.
- Keep streamer-agent signaling independent of node management: direct HTTP from web-stream-client or authenticated signaling through its outbound WebSocket to front-desk.
