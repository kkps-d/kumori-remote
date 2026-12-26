# A: Deploy direct streaming

Configuration A lets you view and control a computer from a browser. Run the
streaming agent on the computer you want to control, then open the web viewer
on the device you want to use. The viewer is a separate website; the agent does
not serve it.

Use this setup on a **trusted LAN or VPN**. Anyone who can reach the agent can
connect and control its desktop. There is no sign-in, and a new connection
replaces the current viewer. The agent's HTTP connection is unencrypted, and
there is no TURN relay to carry streams through otherwise unreachable networks.

```mermaid
flowchart LR
    Browser["Your browser"] -->|"Load the viewer website"| Web["Static web server"]
    Browser <-->|"Direct connection: session control, video, audio and input"| Host["Computer running streamer-agent"]
```

## 1. Prepare the host computer

Choose the guide for the computer whose screen you want to stream:

| Host                                                            | Guide                                                                        |
| --------------------------------------------------------------- | ---------------------------------------------------------------------------- |
| Ubuntu 26.04 LTS x86-64, with a logged-in GNOME Wayland desktop | [Linux runtime guide](../../../streamer-agent/docs/distribution-linux.md)    |
| Windows 11 x86-64, with a logged-in desktop                     | [Windows runtime guide](../../../streamer-agent/docs/distribution-windows.md) |

Both guides start from an agent archive. Obtain the agent and viewer archives
from the same **Build release artifacts** workflow run, or build them using the
[release instructions](../../releases.md). These are prerelease artifacts;
remaining platform and browser acceptance work is tracked in
[STATUS.json](../../../STATUS.json).

Keep the agent running in the desktop session. This setup needs the user to
be logged in; it is not an unattended login-screen service. Once the host guide
is complete, return here to set up the viewer.

## 2. Make the host reachable

Find the host's LAN or VPN IPv4 address in its network settings. For example, if
it is `192.168.1.20`, the agent's default address is `192.168.1.20:8080`.
Replace that example address with your own throughout this guide.

The browser needs two connections to the host:

| Connection                              | What it does                                  | What to allow                                      |
| --------------------------------------- | --------------------------------------------- | -------------------------------------------------- |
| HTTP on TCP port `8080`, unless changed | Starts and ends sessions and changes settings | Browser device → agent                             |
| WebRTC over UDP                         | Carries video, audio and input                | Direct traffic between the browser device and host |

WebRTC negotiates its UDP ports when connecting. Opening TCP `8080` alone is
not enough, and the current agent settings do not provide a fixed UDP port
range. Scope firewall access to trusted devices or your VPN. A VPN must carry
both HTTP and the negotiated WebRTC traffic; an HTTP-only tunnel is insufficient.

Before opening the viewer, visit this URL **from the device running the browser**:

```text
http://192.168.1.20:8080/capabilities
```

You should see JSON describing the host's capture, audio and input capabilities.
A `null` value means a check is unresolved; `false` means the feature is
unavailable, with a reason in the response. This check confirms HTTP access;
the first stream will confirm WebRTC access.

Do not forward the agent's port from a public router. For access from another
network, connect the host and browser device through a trusted VPN first.

## 3. Serve the web viewer

Extract the matching `web-stream-client-<version>-static.tar.gz` archive into its
own directory after [verifying its checksum](../../../web-stream-client/docs/distribution.md).
The extracted `site/` directory is the website. It can be hosted on the browser
device, the streaming host, or another computer the browser can reach.

For a first connection, the included preview server is convenient. With Go 1.24
or newer installed, open a terminal in the extracted viewer directory and run:

```sh
go run serve.go
```

Leave it running and open `http://localhost:5173` **on that same device**. The
preview server accepts only local connections by default.

To serve the viewer to other devices on your trusted network, run this instead:

```sh
go run serve.go --listen 0.0.0.0:5173
```

Allow inbound TCP `5173` on that computer from the intended devices. On the
browser device, open `http://<viewer-server-address>:5173`, replacing the
placeholder with the web server's LAN or VPN address.

For ongoing hosting, any static HTTP server can serve the **contents of `site/`
at `/`**. Go and Node.js are not required for that option. Opening `index.html`
directly from disk is unsupported. Hosting under a path such as `/viewer/`
requires a [viewer build for that path](../../../web-stream-client/README.md#build-and-checks).

Use an **HTTP viewer for the plain HTTP agent** in this guide. Browsers block
an HTTPS page from connecting to a remote HTTP agent. The agent has no built-in
TLS; putting only the viewer behind HTTPS does not solve this.

### If you are working from source

For local development, use Node.js 24 or newer and npm. From the repository root:

```sh
npm --prefix web ci
npm --prefix web-stream-client ci
npm --prefix web-stream-client run dev
```

Open the URL printed by Vite. This replaces the archive-hosting step above.
See the [viewer development guide](../../../web-stream-client/README.md) for
builds and checks.

## 4. Connect and check the stream

Enter `192.168.1.20:8080` in **Streamer agent address**, then select **Connect**.
Enter the agent's address even when the viewer website lives on another server.
`localhost` always means the device running the browser, so use it only when
the browser and agent are on the same computer.

For the first check, use Chrome or another Chromium browser. Firefox may need
OpenH264 enabled; Safari/WebKit validation is pending.

1. Move a window on the host and confirm the browser shows it moving.
2. Click inside the stream and check mouse and keyboard input in a harmless
   application, such as a text editor.
3. Play a sound on the host, then enable audio in the viewer. A browser may
   require a click before it plays sound. Test from a second device to avoid
   capturing the viewer's own playback as an echo.
4. Change the stream resolution or frame rate using the viewer controls and
   check that playback continues.
5. Disconnect, then connect again. Only one viewer can use the agent at a time;
   connecting a second viewer ends the first session.

The stream carries the host's sound, but does not send your microphone to the
host. Clipboard and Keyboard Lock need a trustworthy browser origin; plain HTTP
on a remote LAN address does not provide one. These limits do not prevent basic
streaming.

To use a phone as the gamepad while this viewer plays the stream, use [phone pairing](../../../web-stream-client/headless/docs/controller.md#pair-a-phone-with-a-viewer) with an agent that has an active gamepad backend.

## Stop, restart or update

Disconnect in the viewer to end a session. The agent stays running for the next
connection. Press `Ctrl+C` in the agent's terminal to stop it, and in the preview
server's terminal to stop serving the viewer.

To update, disconnect, stop the agent, and extract a matching agent/viewer pair
into new directories. Keep your local configuration separately, check it against
the new example, then start the new agent and viewer. Recheck video, sound and
input before removing the old installation.

## If something does not work

| Symptom                                                       | What to check first                                                                                                                                   |
| ------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------- |
| `/capabilities` does not load                                 | Confirm the agent is running, its address and port are correct, and the firewall allows TCP access. On Linux, finish the screen-sharing prompt first. |
| The host can reach `/capabilities`, but another device cannot | Check for a loopback-only bind, the host firewall, VPN routes, or Wi-Fi client isolation.                                                             |
| `/capabilities` loads, but the viewer cannot connect          | Serve the viewer over HTTP, check the browser console, and confirm H.264 support.                                                                     |
| Session setup succeeds but no video arrives                   | Check direct UDP reachability and the agent's capture/encoder logs. An HTTP reverse proxy alone cannot carry WebRTC.                                  |
| Video works but input does not                                | On Linux, check `/dev/uinput` permission. On Windows, try a normal application rather than an elevated window. Click inside the stream to focus it.   |
| Audio is silent or echoes                                     | Enable viewer audio and play sound on the host. Test from a second device; the host's mute setting does not mute capture.                             |
| The stream ends when another viewer connects                  | This is expected: configuration A permits one viewer. Reconnect manually when you want to take over.                                                  |

For platform diagnostics, use the [Linux guide](../../../streamer-agent/docs/distribution-linux.md),
[Windows guide](../../../streamer-agent/docs/distribution-windows.md), and
[known issues](../../../streamer-agent/docs/known-issues.md). For client
integration and exact request formats, see the [protocol reference](protocol.md).
