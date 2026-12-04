# Web workspace structure

| Path | Purpose |
| --- | --- |
| `aesthetics/` | Canonical Cirrus tokens, fonts, design documentation, and HTML reference |
| `landing/` | React/Vite landing pages, browser checks, and preview exports |
| `packages/ui/` | Shared React/Base UI controls and styles |
| `package.json`, `package-lock.json` | Workspace commands and pinned dependency graph |
| `tsconfig.json` | TypeScript checking for the landing app and shared library |
| `node_modules/` | Installed dependencies and relative npm workspace links; ignored |

Run web commands from this directory, or use `npm --prefix web run <command>` from the repository root. The package scripts retain paths relative to this workspace; npm links continue to point to `landing/` and `packages/ui/`. The shared stylesheet imports `aesthetics/tokens.css`, whose fonts remain beside it.

`npm run dev -- --port 5173 --strictPort` serves both routes with hot reload. `npm test` builds both prerendered routes and runs the existing browser suite. `npm run screenshots -- --gaming` refreshes local gaming exports. The separate streaming-client workspace remains outside this folder.

The relocation was verified with the full nine-test browser suite, 32 accessibility scans, production/type builds, workspace link checks, local documentation links, and a live development-server check. Installed dependencies were moved together with their workspace links; no reinstall was required.
