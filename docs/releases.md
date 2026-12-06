# Streaming prerelease artifacts

The first distribution targets Ubuntu 26.04 LTS x86-64, Windows x86-64 MSVC, and
a static browser viewer hosted at `/`. GStreamer is installed separately.
The headless npm package remains private.

Release tooling uses Node.js for the viewer build and Go for native-agent
packaging and the viewer's optional local preview server. The Go commands use
only the standard library; Python and Ruff are not required.

Build commands and dependencies stay with their modules:

- [Viewer packaging](../web-stream-client/docs/releases.md)
- [Agent packaging](../streamer-agent/docs/releases.md)

Use the same release label, such as `0.1.0-alpha.1`, for a paired client/agent
build. Labels name the archives and metadata; they do not change package source
versions. The archives include a source commit and dirty status so local work
can be distinguished from a clean release checkout. Each archive has an adjacent
SHA-256 checksum file.

## CI

Run **Build release artifacts** through GitHub Actions' manual workflow dispatch
and supply the release label. It checks and packages the viewer on
`ubuntu-26.04`, the Linux agent on `ubuntu-26.04`, and the Windows agent on
`windows-2022`. These are [GitHub-hosted runner labels](https://docs.github.com/en/actions/how-tos/write-workflows/choose-where-workflows-run/choose-the-runner-for-a-job). The Linux runner is explicit so the binary's libc baseline does
not change when `ubuntu-latest` moves. The Windows build uses MSVC and the
official [GStreamer 1.28.9 installer](https://gstreamer.freedesktop.org/download/) with its published SHA-256 checksum.

Download archives and checksums from the run's three artifacts. They are retained
for 14 days. The workflow has read-only repository permissions and does not
publish GitHub Releases, npm packages, containers, or a hosted viewer. Publishing
from version tags is a later step after the packages pass native acceptance checks.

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

The [2026-12-06 validation](release-validation-2026-12-06.md) passed packaged
Linux/viewer streaming on the existing Ubuntu 26.04 desktop, including native
input and user-confirmed audible playback. It records an initial capture timeout
and RTCP timing diagnostics for follow-up. Opt-in GStreamer tests were skipped
at the user's request. Windows native checks are user-owned; hosted CI,
clean-machine installation, and Safari/WebKit verification remain pending.
Track outstanding work in [WORK.md](../WORK.md).
