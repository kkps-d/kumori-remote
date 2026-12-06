# Build a viewer archive

Use Node.js 24 or newer, npm, Git, and `tar`. Follow the [workspace setup and checks](../README.md), then run from `web-stream-client/`:

```sh
npm run package -- --version 0.1.0-alpha.1
```

Packaging rebuilds the viewer for hosting at `/` and writes `dist/web-stream-client-<version>-static.tar.gz`. Serve the extracted `site/` directory using the [distribution instructions](distribution.md). Go is needed only for the included optional preview server. See the [shared release process](../../docs/releases.md) for acceptance checks.
