# Development

Install the shared UI workspace with `npm --prefix ../web ci`, then run `npm ci` at this module's root. The separate lockfiles pin each workspace. The headless package has no runtime dependencies; React, Vite, Tailwind layout utilities, and the local `@kumori/ui` dependency belong to the UI.

`npm run dev` builds headless before starting Vite. When editing the library, run its compiler in another terminal:

```sh
npm run build -w @kumori/web-stream-client -- --watch
```

Root build arguments are forwarded to Vite. For example, `npm run build -- --base /viewer/` keeps generated asset URLs suitable for the existing same-origin game service. The UI build emits only the full viewer.

`npm test` builds the library first, then runs package tests. Headless tests import the built public package, including in a fresh Node process that rejects access to browser globals. UI tests cover storage, launch links, and the legacy game adapter. Keep tests with the package that owns the behavior.

`npm run test:browser` runs the real connection page and viewer components in Chromium, using a synthetic media track and in-memory connection in a test-only fixture. It checks layout, both themes, accessibility, menu callbacks, disabled-control explanations, focus return, and fullscreen. Install Chromium with `npx playwright install chromium`, or set `KUMORI_BROWSER_PATH` to an existing executable. The browser harness uses port 5191 and writes ignored screenshots under `ui/.impeccable/review/`.

Format after code edits with `npm run format`; run format checks, lint, both test suites, and the production build before delivery.
