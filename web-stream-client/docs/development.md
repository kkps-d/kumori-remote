# Development

Install once with `npm ci` at the module root. The workspace lockfile pins both packages and their tools. The headless package has no runtime dependencies; React, Vite, Tailwind, and shadcn components belong to the UI.

`npm run dev` builds headless before starting Vite. When editing the library, run its compiler in another terminal:

```sh
npm run build -w @kumori/web-stream-client -- --watch
```

Root build arguments are forwarded to Vite. For example, `npm run build -- --base /viewer/` keeps generated asset URLs suitable for the existing same-origin game service. The UI build emits only the full viewer.

`npm test` builds the library first, then runs package tests. Headless tests import the built public package, including in a fresh Node process that rejects access to browser globals. UI tests cover storage, launch links, and the legacy game adapter. Keep tests with the package that owns the behavior.

Format after code edits with `npm run format`; run format checks, lint, tests, and the production build before delivery. Two inherited Fast Refresh lint warnings concern component variant exports in the existing Button and Badge primitives. The production bundle also retains Vite's large-chunk advisory.
