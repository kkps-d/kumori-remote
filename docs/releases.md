# Streaming prerelease artifacts

Build the [agent](../streamer-agent/docs/releases.md) and [static viewer](../web-stream-client/docs/releases.md) from a clean checkout with the same release label. The label names the archives independently of the source package versions. Reusing a label replaces its local archive. Each archive includes source commit and dirty status metadata and has an adjacent SHA-256 checksum.

Run **Build release artifacts** manually in GitHub Actions and supply the label. Download the viewer and both native-agent archives from the run. Linux builds target Ubuntu 26.04 LTS x86-64 to keep a fixed libc baseline. Windows builds use x86-64 MSVC. GStreamer is installed separately. Publishing is deferred until native acceptance checks pass. The headless npm package stays private.

## Acceptance checks

Automated builds and synthetic browser tests do not establish native streaming
support. Before calling a prerelease validated:

1. Verify checksums and extract all archives into fresh directories.
2. Install only the documented runtime dependencies on Ubuntu 26.04 and Windows
   11 x86-64; check startup without development headers or repository files.
3. Serve the extracted viewer's `site/`. Check that all assets load from `/`.
4. Connect to each agent. Verify capture approval, video, audible audio, keyboard,
   pointer, touch where supported, live stream settings, disconnect, and reconnect.
5. Record tested OS/runtime/browser/GPU versions and remaining known issues.

Track outstanding release checks in [STATUS.json](../STATUS.json).
