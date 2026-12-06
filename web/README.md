# Kumori web interfaces

The web presentation workspace contains the [React landing pages](landing/README.md), [shared Base UI components](packages/ui/README.md), and the canonical [Cirrus design system](aesthetics/README.md). Package manifests, the lockfile, TypeScript configuration, installed dependencies, and generated tooling files stay in this folder.

## Setup

Use Node.js 24 or newer. From the repository root:

```sh
cd web
npm ci
npm run dev
```

Open `/` for the general landing page or `/gaming/` for the gaming variant. From the repository root, `npm --prefix web run dev` is equivalent. Both pages support live reload.

## Build and verify

Run inside `web/`:

```sh
npm run format:check
npm test
```

Browser checks need Chrome or Chromium. Install Chromium with `npx playwright install chromium` or set `KUMORI_BROWSER_PATH` to an existing executable.

The build produces `landing/dist/`. Dependencies live in `web/node_modules/`; build and review outputs are ignored by `web/.gitignore`.

## Boundaries and known limits

The streaming client remains an independent module at `../web-stream-client/` and consumes `@kumori/ui` through a local package link. Install both workspaces when working on the viewer. The landing pages are local previews with illustrative content; this workspace does not deploy or start a streaming backend.
