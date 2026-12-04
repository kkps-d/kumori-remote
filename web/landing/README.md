# Kumori landing page

A React landing page using the shared [`@kumori/ui`](../packages/ui/README.md) library and the selected [Cirrus design system](../aesthetics/DESIGN.md). Built with Vite and prerendered to static HTML.

## Setup

From the repository root, with Node.js 24 or newer:

```sh
cd web
npm ci
npm run dev
```

Open the URL Vite prints. The streaming client has its own workspace and is unchanged.

The original page lives at `/`. A gaming-focused variant lives at `/gaming/`, with an animated gameplay/proxy/game-host scene and gaming-specific copy. Both routes are prerendered and share the same Cirrus components. Generate its screenshots with `npm run screenshots -- --gaming`.

## Build and verify

Run these commands from `web/`:

```sh
npm run format:check
npm test
npm run screenshots
```

`npm test` includes type checking, a production build, and Chrome integration checks. Install a browser with `npx playwright install chromium` if Chrome is not installed; `KUMORI_BROWSER_PATH` can select a browser executable. Screenshots are exported at 2× resolution to [`exports/`](exports/README.md).

`npm run build` outputs `landing/dist`, ready for static hosting. Preview it with `npm run preview -w @kumori/landing`.

## Features

- Canonical Cirrus fonts and tokens, responsive layouts, and a persistent light/dark toggle.
- Keyboard-accessible app/game/desktop tabs, deployment tabs, and FAQ disclosures.
- Compact gaming topology with six gameplay loops, original SVG hardware, bidirectional particles, and activity lights. Motion follows reduced-motion preferences and stops offscreen or in hidden tabs.
- Local setup guidance with clipboard confirmation and manual-copy recovery.
- Prerendered product content and setup instructions available without JavaScript.

## Known limits

Resource names are illustrative; no streaming, accounts, or backend connections are created. The wider managed platform is explicitly described as in development. Setup requires a separately running compatible streaming agent; this page does not install one. Interactive tabs and disclosures require JavaScript. Nothing is deployed by the build.

See [implementation notes](docs/implementation.md).

For an animated hero preview, install Playwright’s recorder with `npx playwright install ffmpeg`, then run `KUMORI_FFMPEG_PATH=/path/to/ffmpeg npm run screenshots -- --gaming --motion`. This adds GIF and MP4 exports alongside the stills.
