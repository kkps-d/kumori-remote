# Build a viewer archive

Use Node.js 24 or newer, npm, Git, and `tar`. From this module:

```sh
npm --prefix ../web ci
npm ci
npm run format:check
npm run lint
npm test
npm run test:browser
npm run package -- --version 0.1.0-alpha.1
```

Browser checks need Chromium (`npx playwright install --with-deps chromium` on
a fresh Linux CI runner). Packaging always rebuilds the headless library and
viewer with the `/` base path. It includes the shared `@kumori/ui` source package
and its assets in the static bundle; no landing page build is needed.

Outputs under ignored `dist/`:

- `web-stream-client-<version>-static.tar.gz`
- The adjacent `.tar.gz.sha256` checksum file.

The archive has one named directory containing `site/`, a deployment `README.md`,
an optional standard-library Go preview server (`serve.go`), and `release.json`.
Go is needed only to run that preview helper; the viewer build still uses Node.js.
Format/check its source with `gofmt -w scripts/serve.go` and `go vet scripts/serve.go`
from this module. The metadata records the release label separately from the
private UI package's source version (`0.0.0`), the Git commit and dirty status,
Node version, build time, and base path. Local packages can include uncommitted
changes; use a clean checkout for distributable releases. Rebuilding the same
label replaces that label's archive. Byte-for-byte reproducibility is not promised.

Extract and serve `site/` following [distribution instructions](distribution.md).
Check that the page, scripts, styles, fonts, and favicon load, then connect to a
packaged agent and exercise video, audio, input, settings, and disconnect.
The headless package remains private and is not distributed separately.

See the shared [release process](../../docs/releases.md) for CI and validation status.
