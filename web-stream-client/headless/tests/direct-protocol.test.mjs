import assert from "node:assert/strict"
import test from "node:test"
import {
  connectToStreamerAgent,
  getStreamerAgentCapabilities,
  createStreamClient,
  SessionEndedError,
} from "@kumori/web-stream-client"

const flush = () => new Promise(setImmediate)
const capabilities = {
  protocolVersion: 1,
  codecs: { video: ["H264"], audio: ["opus"] },
  inputMessages: ["move", "moveBy", "button", "wheel", "key", "touch", "releaseAll", "cursor"],
  configuredLimits: {
    maxResolution: { width: null, height: null },
    framerate: 120,
    bitrateKbps: 50000,
  },
  defaults: { framerate: 30, bitrateKbps: 8000 },
  sessionEvents: "sse",
  source: null,
  encoders: null,
  audioAvailable: null,
  inputAvailable: null,
  touchSupported: null,
  audioUnavailableReason: null,
  inputUnavailableReason: null,
}
const active = {
  ...capabilities,
  state: "active",
  source: { width: 1920, height: 1080 },
  settings: { width: 1280, height: 720, framerate: 30, bitrateKbps: 2000, encoder: "x264" },
  encoders: [{ id: "x264", label: "x264", available: true, unavailableReason: null }],
  limits: { resolution: { width: 1920, height: 1080 }, framerate: 120, bitrateKbps: 50000 },
}
class Peer extends EventTarget {
  static created = 0
  static last
  connectionState = "connected"
  iceGatheringState = "complete"
  closed = false
  constructor() {
    super()
    Peer.created++
    Peer.last = this
  }
  addTransceiver() {}
  createDataChannel() {
    return Object.assign(new EventTarget(), { readyState: "open", send() {} })
  }
  async createOffer() {
    return { type: "offer", sdp: "offer" }
  }
  async setLocalDescription(description) {
    this.localDescription = description
  }
  async setRemoteDescription(description) {
    this.remoteDescription = description
  }
  close() {
    this.closed = true
    this.connectionState = "closed"
    this.dispatchEvent(new Event("connectionstatechange"))
  }
}
class Events extends EventTarget {
  static last
  static onCreate
  closed = false
  constructor(url) {
    super()
    this.url = url
    Events.last = this
    Events.onCreate?.(this)
  }
  close() {
    this.closed = true
  }
  end(reason = "replaced") {
    this.dispatchEvent(
      new MessageEvent("sessionEnded", { data: JSON.stringify({ sessionId: "abc", reason }) }),
    )
  }
  error() {
    this.onerror?.(new Event("error"))
  }
}
function fixture(t, respond) {
  Events.onCreate = undefined
  t.mock.method(globalThis, "RTCPeerConnection", Peer)
  t.mock.method(globalThis, "EventSource", Events)
  t.mock.method(
    globalThis,
    "MediaStream",
    class {
      addTrack() {}
      getTracks() {
        return []
      }
    },
  )
  const requests = []
  t.mock.method(globalThis, "fetch", async (url, init = {}) => {
    const request = { url: String(url), method: init.method ?? "GET", init }
    requests.push(request)
    const custom = respond?.(request)
    if (custom !== undefined) return custom
    if (request.url.endsWith("/capabilities")) return Response.json(capabilities)
    if (request.method === "POST")
      return new Response("answer", { status: 201, headers: { Location: "/sessions/abc" } })
    if (request.method === "DELETE") return new Response(null, { status: 204 })
    return Response.json(active)
  })
  return requests
}
// Supply globals only in these tests; the package must not access them during import.
globalThis.RTCPeerConnection ??= Peer
globalThis.EventSource ??= Events
globalThis.MediaStream ??= class {
  addTrack() {}
  getTracks() {
    return []
  }
}

test("capabilities precede WebRTC creation and partial capabilities do not prevent connection", async (t) => {
  const created = Peer.created
  const requests = fixture(t, ({ url }) => {
    if (url.endsWith("/capabilities")) {
      assert.equal(Peer.created, created)
      return Response.json(capabilities)
    }
  })
  const connection = await connectToStreamerAgent("pc:9000", new AbortController().signal)
  assert.deepEqual(
    requests.map((r) => `${r.method} ${r.url}`),
    [
      "GET http://pc:9000/capabilities",
      "POST http://pc:9000/offer",
      "GET http://pc:9000/sessions/abc",
    ],
  )
  assert.equal(connection.capabilities.source, null)
  assert.equal(Events.last.url, "http://pc:9000/sessions/abc/events")
  connection.close()
  assert.equal(Events.last.closed, true)
  assert.equal(requests.filter((r) => r.method === "DELETE").length, 1)
})

test("cancelled capability preflight never posts an offer", async (t) => {
  const requests = fixture(t)
  const attempt = new AbortController()
  attempt.abort()
  await assert.rejects(connectToStreamerAgent("pc", attempt.signal), { name: "AbortError" })
  assert.equal(requests.filter((r) => r.method === "POST").length, 0)
})

test("capability HTTP errors are surfaced without creating a peer", async (t) => {
  const created = Peer.created
  fixture(t, () => new Response("Discovery failed", { status: 500 }))
  await assert.rejects(getStreamerAgentCapabilities("pc"), /Discovery failed/)
  assert.equal(Peer.created, created)
})

test("terminal SSE closes resources, preserves its first reason, and replays to late listeners", async (t) => {
  const requests = fixture(t)
  const connection = await connectToStreamerAgent("pc", new AbortController().signal)
  const events = Events.last
  events.end("replaced")
  events.end("connectionLost")
  let terminal
  connection.subscribeSessionEnded((ended) => {
    terminal = ended
  })
  assert.equal(terminal.reason, "replaced")
  assert.equal(Peer.last.closed, true)
  assert.equal(events.closed, true)
  assert.equal(requests.filter((r) => r.method === "DELETE").length, 0)
  await assert.rejects(connection.getStreamInfo())
})

test("replacement before initial session lookup is a typed terminal result", async (t) => {
  fixture(t, ({ url }) =>
    url.endsWith("/sessions/abc")
      ? Response.json({ sessionId: "abc", state: "ended", reason: "replaced" })
      : undefined,
  )
  await assert.rejects(
    connectToStreamerAgent("pc", new AbortController().signal),
    (error) => error instanceof SessionEndedError && error.session.reason === "replaced",
  )
  assert.equal(Events.last.closed, true)
  assert.equal(Peer.last.closed, true)
})

test("SSE failures share an independent status request while PATCH is pending", async (t) => {
  let patch,
    status,
    monitor = false
  const requests = fixture(t, ({ method, url }) => {
    if (method === "PATCH")
      return new Promise((resolve) => {
        patch = resolve
      })
    if (monitor && url.endsWith("/sessions/abc") && method === "GET")
      return new Promise((resolve) => {
        status = resolve
      })
  })
  const connection = await connectToStreamerAgent("pc", new AbortController().signal)
  const updating = connection.updateStreamSettings({ framerate: 60 })
  await flush()
  monitor = true
  Events.last.error()
  Events.last.error()
  void connection.checkSessionStatus()
  await flush()
  assert.equal(
    requests.filter((r) => r.method === "GET" && r.url.endsWith("/sessions/abc")).length,
    2,
  )
  assert.equal(Peer.last.closed, false)
  status(Response.json({ sessionId: "abc", state: "ended", reason: "agentShutdown" }))
  await flush()
  assert.equal(Peer.last.closed, true)
  patch(Response.json(active))
  await assert.rejects(updating)
})

test("an SSE error alone leaves healthy media alive, while a missing session ends it", async (t) => {
  let missing = false
  fixture(t, ({ url }) =>
    missing && url.endsWith("/sessions/abc") ? new Response(null, { status: 404 }) : undefined,
  )
  const client = createStreamClient()
  await client.connect("pc")
  Events.last.error()
  await flush()
  assert.equal(client.getSnapshot().status, "connected")
  missing = true
  Events.last.error()
  await flush()
  assert.equal(client.getSnapshot().status, "ended")
  assert.equal(client.getSnapshot().reason, null)
  client.dispose()
})

test("disconnected notifications do not extend the deadline and recovery cancels it", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] })
  fixture(t)
  const client = createStreamClient()
  await client.connect("pc")
  const peer = Peer.last
  const change = (state) => {
    peer.connectionState = state
    peer.dispatchEvent(new Event("connectionstatechange"))
  }
  change("disconnected")
  t.mock.timers.tick(7000)
  change("disconnected")
  t.mock.timers.tick(1000)
  assert.equal(client.getSnapshot().status, "failed")
  client.dispose()
  const recovered = createStreamClient()
  await recovered.connect("pc")
  Peer.last.connectionState = "disconnected"
  Peer.last.dispatchEvent(new Event("connectionstatechange"))
  t.mock.timers.tick(7000)
  Peer.last.connectionState = "connected"
  Peer.last.dispatchEvent(new Event("connectionstatechange"))
  t.mock.timers.tick(1000)
  assert.equal(recovered.getSnapshot().status, "connected")
  recovered.dispose()
})

test("terminal SSE ends a reconnect wait immediately without starting a new session", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] })
  const requests = fixture(t)
  const client = createStreamClient()
  await client.connect("pc")
  Peer.last.connectionState = "disconnected"
  Peer.last.dispatchEvent(new Event("connectionstatechange"))
  Events.last.end("captureFailed")
  assert.equal(client.getSnapshot().status, "ended")
  assert.equal(client.getSnapshot().reason, "captureFailed")
  t.mock.timers.tick(8000)
  assert.equal(client.getSnapshot().status, "ended")
  assert.equal(requests.filter((r) => r.method === "POST").length, 1)
  client.dispose()
})

test("a terminal event during the initial GET cannot be overwritten by an active reply", async (t) => {
  let reply
  fixture(t, ({ url }) =>
    url.endsWith("/sessions/abc")
      ? new Promise((resolve) => {
          reply = resolve
        })
      : undefined,
  )
  const pending = connectToStreamerAgent("pc", new AbortController().signal)
  await flush()
  Events.last.end("replaced")
  reply(Response.json(active))
  await assert.rejects(
    pending,
    (error) => error instanceof SessionEndedError && error.session.reason === "replaced",
  )
  assert.equal(Events.last.closed, true)
})

test("status request timeout leaves healthy media running and permits a later check", async (t) => {
  const deadlines = []
  t.mock.method(AbortSignal, "timeout", (milliseconds) => {
    const controller = new AbortController()
    deadlines.push({ milliseconds, controller })
    return controller.signal
  })
  let stalled = false
  const requests = fixture(t, ({ url, init }) => {
    if (stalled && url.endsWith("/sessions/abc"))
      return new Promise((_, reject) => {
        init.signal.addEventListener("abort", () => reject(init.signal.reason), { once: true })
      })
  })
  const client = createStreamClient()
  await client.connect("pc")
  stalled = true
  Events.last.error()
  await flush()
  assert.equal(deadlines.at(-1).milliseconds, 3000)
  deadlines.at(-1).controller.abort(new DOMException("Timed out", "TimeoutError"))
  await flush()
  assert.equal(client.getSnapshot().status, "connected")
  stalled = false
  Events.last.error()
  await flush()
  assert.equal(
    requests.filter((r) => r.method === "GET" && r.url.endsWith("/sessions/abc")).length,
    3,
  )
  client.dispose()
})

test("cancelling direct setup deletes a late offer's session exactly once", async (t) => {
  let reply
  const requests = fixture(t, ({ method }) =>
    method === "POST"
      ? new Promise((resolve) => {
          reply = resolve
        })
      : undefined,
  )
  const attempt = new AbortController()
  const pending = connectToStreamerAgent("pc", attempt.signal)
  await flush()
  attempt.abort()
  assert.equal(Peer.last.closed, true)
  reply(new Response("answer", { status: 201, headers: { Location: "/sessions/abc" } }))
  await assert.rejects(pending, { name: "AbortError" })
  assert.equal(requests.filter((r) => r.method === "DELETE").length, 1)
})

test("close while a terminal HTTP response is pending rejects as cancellation, not an undefined terminal", async (t) => {
  const { observeSession } = await import("../dist/session-lifecycle.js")
  fixture(t)
  let resolve
  const observer = observeSession(
    new URL("http://pc/sessions/abc"),
    () => {},
    () =>
      new Promise((done) => {
        resolve = done
      }),
  )
  const pending = observer.read()
  observer.close()
  resolve(new Response(null, { status: 404 }))
  await assert.rejects(pending, { name: "AbortError" })
})

test("PATCH observation has a finite timeout independent of status checks", async (t) => {
  const { observeSession } = await import("../dist/session-lifecycle.js")
  fixture(t)
  const durations = []
  t.mock.method(AbortSignal, "timeout", (duration) => {
    durations.push(duration)
    return new AbortController().signal
  })
  const observer = observeSession(
    new URL("http://pc/sessions/abc"),
    () => {},
    async () => Response.json(active),
  )
  await observer.read({ method: "PATCH" })
  assert.deepEqual(durations, [45000])
  observer.close()
})

test("ICE failure lets terminal observation retain capture failure within the bounded grace", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] })
  fixture(t)
  const client = createStreamClient()
  await client.connect("pc")
  Peer.last.connectionState = "failed"
  Peer.last.dispatchEvent(new Event("connectionstatechange"))
  assert.notEqual(client.getSnapshot().status, "failed")
  Events.last.end("captureFailed")
  await flush()
  assert.equal(client.getSnapshot().status, "ended")
  assert.equal(client.getSnapshot().reason, "captureFailed")
  t.mock.timers.tick(1000)
  assert.equal(client.getSnapshot().status, "ended")
  client.dispose()
})
