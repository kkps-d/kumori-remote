# Run the web viewer

This archive contains the static Kumori viewer in `site/`. Serve the contents of
that directory at the root (`/`) of an HTTP server. No Node.js installation or
build step is needed on the hosting server. The streaming agent runs separately.

For a local check with Go 1.24 or newer installed, run the included optional
preview server from the extracted directory:

```sh
go run serve.go
```

The preview listens only on `127.0.0.1:5173` by default. Use `--listen` and
`--directory` to change its address or source directory. It uses only Go's standard
library. An existing static web server can serve `site/` without Go or Node.js.

Open `http://localhost:5173` and enter the agent address, for example
`192.168.1.20:8080`. Opening `index.html` directly as a local file is unsupported.
This build targets `/`; hosting beneath `/viewer/` needs a separate source build
with that base path.

Use an HTTP viewer with a plain HTTP agent on a trusted LAN or VPN. An HTTPS
viewer requires HTTPS signaling. The direct agent does not provide TLS itself.
Browsers can require a click to enable audio, fullscreen, and Pointer Lock.
Firefox may need OpenH264 enabled. Safari/WebKit validation is pending.

`release.json` records the release label, source commit, dirty working-tree
status, and build information. Verify the adjacent `.sha256` file before
extracting the archive:

```sh
sha256sum -c web-stream-client-<version>-static.tar.gz.sha256
```
