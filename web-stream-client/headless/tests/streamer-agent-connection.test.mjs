import assert from "node:assert/strict"
import test from "node:test"
import {
  connectHttpSession,
  parseStreamerAgentAddress,
  scaleToHeight,
} from "@kumori/web-stream-client"

// Exercise the shared offer/settings transport; direct capability/SSE behavior has separate tests.
function connectTransport(address, signal) {
  return connectHttpSession(new URL("/offer", parseStreamerAgentAddress(address)), signal)
}

test("parses addresses, adding the streamer agent's port only when none was typed", () => {
  for (const [typed, href] of [
    ["192.168.1.20", "http://192.168.1.20:8080/"],
    ["  pc.local:9000  ", "http://pc.local:9000/"],
    ["PC", "http://pc:8080/"],
    ["pc/path", "http://pc:8080/path"],
    ["http://pc:80", "http://pc/"],
    ["https://pc", "https://pc:8080/"],
    ["[::1]", "http://[::1]:8080/"],
    ["[::1]:9000", "http://[::1]:9000/"],
  ]) {
    assert.equal(parseStreamerAgentAddress(typed).href, href, typed)
  }
})

test("scales to a height with an even width", () => {
  assert.deepEqual(scaleToHeight({ width: 1920, height: 1080 }, 720), { width: 1280, height: 720 })
  assert.deepEqual(scaleToHeight({ width: 2560, height: 1080 }, 720), { width: 1706, height: 720 })
  assert.deepEqual(scaleToHeight({ width: 1366, height: 768 }, 720), { width: 1280, height: 720 })
})

const relayOffer = "v=0\r\na=candidate:1 1 udp 1 172.30.42.2 49160 typ relay\r\n"
class FakePeerConnection {
  static last
  iceGatheringState = "complete"
  connectionState = "connected"
  steps = []
  closed = false
  onRemoteDescription = () => {}

  constructor(configuration) {
    this.configuration = configuration
    FakePeerConnection.last = this
  }
  addTransceiver(kind) {
    this.steps.push(`transceiver ${kind}`)
  }
  createDataChannel(label) {
    this.steps.push(`channel ${label}`)
    return Object.assign(new EventTarget(), { label })
  }
  async createOffer() {
    this.steps.push("offer")
    return {
      type: "offer",
      sdp: this.configuration?.iceTransportPolicy === "relay" ? relayOffer : "offer-sdp",
    }
  }
  async setLocalDescription(description) {
    this.localDescription = description
  }
  async setRemoteDescription(description) {
    this.remoteDescription = description
    this.onRemoteDescription()
  }
  addEventListener() {}
  removeEventListener() {}
  close() {
    this.closed = true
  }
}

globalThis.RTCPeerConnection = FakePeerConnection
globalThis.MediaStream = class {
  addTrack() {}
  getTracks() {
    return []
  }
}

/** Replaces fetch for one test; `respond` gets each request and returns a Response or a promise of one. */
function stubFetch(t, respond) {
  const requests = []
  t.mock.method(globalThis, "fetch", async (url, init = {}) => {
    const request = { url: String(url), method: init.method ?? "GET", init }
    requests.push(request)
    return respond(request)
  })
  return requests
}

const answer = () =>
  new Response("answer-sdp", { status: 201, headers: { Location: "/sessions/abc" } })

function agent(request) {
  if (request.url.endsWith("/offer")) return answer()
  if (request.method === "DELETE") return new Response(null, { status: 204 })
  return Response.json({ settings: { width: 1920 } })
}

test("creates the input channel before the offer so the SDP includes it", async (t) => {
  stubFetch(t, agent)
  const connection = await connectTransport("pc", new AbortController().signal)

  assert.deepEqual(FakePeerConnection.last.steps, [
    "transceiver video",
    "transceiver audio",
    "channel input",
    "offer",
  ])
  assert.equal(connection.input.label, "input")
})

test("posts the offer and ends the session at the URL the streamer agent returned", async (t) => {
  const requests = stubFetch(t, agent)
  const connection = await connectTransport("pc:9000", new AbortController().signal)

  assert.equal(requests[0].url, "http://pc:9000/offer")
  assert.equal(requests[0].init.headers["Content-Type"], "application/sdp")
  assert.equal(requests[0].init.body, "offer-sdp")
  assert.deepEqual(FakePeerConnection.last.remoteDescription, { type: "answer", sdp: "answer-sdp" })

  connection.close()
  assert.equal(FakePeerConnection.last.closed, true)
  assert.equal(requests[1].url, "http://pc:9000/sessions/abc")
  assert.equal(requests[1].method, "DELETE")
  assert.equal(requests[1].init.keepalive, true)
})

test("cancelling before the offer is sent leaves the streamer agent's current viewer alone", async (t) => {
  const requests = stubFetch(t, agent)
  const attempt = new AbortController()
  attempt.abort()

  await assert.rejects(connectTransport("pc", attempt.signal), { name: "AbortError" })
  assert.equal(requests.length, 0)
  assert.equal(FakePeerConnection.last.closed, true)
})

test("cancelling after the streamer agent answered ends the session it started", async (t) => {
  const requests = stubFetch(t, agent)
  const attempt = new AbortController()
  const connecting = connectTransport("pc", attempt.signal)
  FakePeerConnection.last.onRemoteDescription = () => attempt.abort()

  await assert.rejects(connecting, { name: "AbortError" })
  assert.deepEqual(
    requests.map((request) => `${request.method} ${request.url}`),
    ["POST http://pc:8080/offer", "DELETE http://pc:8080/sessions/abc"],
  )
})

test("explains why the streamer agent couldn't be reached or refused the offer", async (t) => {
  const responses = [
    [
      () => Promise.reject(new TypeError("fetch failed")),
      /Couldn't reach the streamer agent at pc:8080/,
    ],
    [
      () => new Response("The offer has no constrained-baseline H.264 codec.", { status: 400 }),
      /no constrained-baseline/,
    ],
    [() => new Response("", { status: 500 }), /The streamer agent responded with 500\./],
  ]
  for (const [respond, message] of responses) {
    t.mock.restoreAll()
    stubFetch(t, respond)
    await assert.rejects(connectTransport("pc", new AbortController().signal), { message })
    assert.equal(FakePeerConnection.last.closed, true)
  }
})

test("explains failed session requests", async (t) => {
  let respond
  stubFetch(t, (request) => (request.url.endsWith("/offer") ? answer() : respond()))
  const connection = await connectTransport("pc", new AbortController().signal)

  for (const [response, message] of [
    [() => new Response("", { status: 404 }), "The stream session has ended."],
    [() => Promise.reject(new TypeError("fetch failed")), "Couldn't reach the streamer agent."],
    [
      () => new Response("Frame rate must be 1–120 fps.", { status: 400 }),
      "Frame rate must be 1–120 fps.",
    ],
  ]) {
    respond = response
    await assert.rejects(connection.updateStreamSettings({ framerate: 0 }), { message })
  }
})

test("fails session requests when the streamer agent gave no session URL", async (t) => {
  stubFetch(t, () => new Response("answer-sdp", { status: 201 }))
  const connection = await connectTransport("pc", new AbortController().signal)

  await assert.rejects(connection.getStreamInfo(), {
    message: "The streamer agent didn't return a session URL.",
  })
})

test("sends settings requests one at a time, in order, even after a failure", async (t) => {
  const pending = []
  const requests = stubFetch(t, (request) =>
    request.url.endsWith("/offer") ? answer() : new Promise((resolve) => pending.push(resolve)),
  )
  const connection = await connectTransport("pc", new AbortController().signal)
  const patches = () =>
    requests.filter((request) => request.method === "PATCH").map((request) => request.init.body)

  const first = connection.updateStreamSettings({ framerate: 60 })
  const second = connection.updateStreamSettings({ framerate: 30 })
  await new Promise(setImmediate)
  assert.deepEqual(patches(), ['{"framerate":60}'])
  assert.equal(requests[1].url, "http://pc:8080/sessions/abc")
  assert.equal(requests[1].init.headers["Content-Type"], "application/json")

  pending.shift()(new Response("Encoder failed", { status: 500 }))
  await assert.rejects(first, { message: "Encoder failed" })
  await new Promise(setImmediate)
  assert.deepEqual(patches(), ['{"framerate":60}', '{"framerate":30}'])

  assert.equal(requests[2].url, "http://pc:8080/sessions/abc")
  assert.equal(requests[2].init.headers["Content-Type"], "application/json")

  pending.shift()(Response.json({ settings: { framerate: 30 } }))
  assert.deepEqual(await second, { settings: { framerate: 30 } })
})

test("reads stream info and encoding stats from the session URL", async (t) => {
  const requests = stubFetch(t, agent)
  const connection = await connectTransport("pc", new AbortController().signal)

  await connection.getStreamInfo()
  await connection.getEncodingStats()
  assert.deepEqual(
    requests.slice(1).map((request) => `${request.method} ${request.url}`),
    ["GET http://pc:8080/sessions/abc", "GET http://pc:8080/sessions/abc/stats"],
  )
})

test("closing twice ends one session and cancels queued settings", async (t) => {
  const requests = stubFetch(t, agent)
  const connection = await connectTransport("pc", new AbortController().signal)
  const queued = connection.updateStreamSettings({ framerate: 30 })
  connection.close()
  connection.close()
  await assert.rejects(queued, { name: "AbortError" })
  assert.equal(requests.filter((r) => r.method === "DELETE").length, 1)
  assert.equal(requests.filter((r) => r.method === "PATCH").length, 0)
})

test("cancelling ICE gathering removes its listener and never posts an offer", async (t) => {
  const listeners = new Map()
  t.mock.method(FakePeerConnection.prototype, "setLocalDescription", async function (description) {
    this.localDescription = description
    this.iceGatheringState = "gathering"
  })
  t.mock.method(FakePeerConnection.prototype, "addEventListener", (type, listener) =>
    listeners.set(type, listener),
  )
  t.mock.method(FakePeerConnection.prototype, "removeEventListener", (type) =>
    listeners.delete(type),
  )
  const requests = stubFetch(t, agent)
  const attempt = new AbortController()
  const pending = connectTransport("pc", attempt.signal)
  await new Promise(setImmediate)
  attempt.abort()
  await assert.rejects(pending, { name: "AbortError" })
  assert.equal(listeners.size, 0)
  assert.equal(requests.length, 0)
  assert.equal(FakePeerConnection.last.closed, true)
})

test("cancelling an in-flight offer closes the peer and deletes its late session once", async (t) => {
  let respond
  const requests = stubFetch(t, (request) =>
    request.url.endsWith("/offer")
      ? new Promise((resolve) => {
          respond = resolve
        })
      : new Response(null, { status: 204 }),
  )
  const attempt = new AbortController()
  const pending = connectTransport("pc", attempt.signal)
  await new Promise(setImmediate)
  attempt.abort()
  assert.equal(FakePeerConnection.last.closed, true)
  respond(answer())
  await assert.rejects(pending, { name: "AbortError" })
  assert.equal(requests.filter((r) => r.method === "DELETE").length, 1)
})

const starting = () =>
  new Response("The capture source is still starting. Waiting for frames.", {
    status: 503,
    headers: { "Retry-After": "1" },
  })
const settle = () => new Promise((resolve) => setImmediate(resolve))

test("retries source initialization with the same offer and peer until ready", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout", "Date"] })
  let attempts = 0
  const requests = stubFetch(t, (request) => {
    if (request.method === "POST" && ++attempts < 3) return starting()
    return agent(request)
  })
  const pending = connectTransport("pc", new AbortController().signal)
  await settle()
  t.mock.timers.tick(1000)
  await settle()
  t.mock.timers.tick(1000)
  const connection = await pending
  assert.equal(attempts, 3)
  assert.deepEqual(
    requests.filter((r) => r.method === "POST").map((r) => r.init.body),
    ["offer-sdp", "offer-sdp", "offer-sdp"],
  )
  assert.equal(FakePeerConnection.last.steps.filter((step) => step === "offer").length, 1)
  connection.close()
})

test("permanent encoder failure and unrelated service unavailability are not retried", async (t) => {
  for (const status of [500, 503]) {
    const requests = stubFetch(t, () => new Response("No H.264 encoder is available", { status }))
    await assert.rejects(connectTransport("pc", new AbortController().signal), /No H.264 encoder/)
    assert.equal(requests.length, 1)
    assert.equal(FakePeerConnection.last.closed, true)
    t.mock.restoreAll()
  }
})

test("cancelling while waiting for source readiness closes the peer and stops retries", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout", "Date"] })
  const requests = stubFetch(t, starting)
  const controller = new AbortController()
  const pending = connectTransport("pc", controller.signal)
  const rejected = assert.rejects(pending, { name: "AbortError" })
  await settle()
  controller.abort()
  await rejected
  t.mock.timers.tick(90000)
  await settle()
  assert.equal(requests.length, 1)
  assert.equal(FakePeerConnection.last.closed, true)
})

test("source readiness has a 90 second retry deadline and cleans up the peer", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout", "Date"] })
  const requests = stubFetch(t, starting)
  const pending = connectTransport("pc", new AbortController().signal)
  const rejected = assert.rejects(pending, /did not become ready within 90 seconds/)
  await settle()
  t.mock.timers.tick(90000)
  await rejected
  assert.equal(requests.length, 1)
  assert.equal(FakePeerConnection.last.closed, true)
})

test("cancelling a retry deletes a session returned after cancellation exactly once", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout", "Date"] })
  let attempts = 0
  let respond
  const requests = stubFetch(t, (request) => {
    if (request.method !== "POST") return agent(request)
    if (++attempts === 1) return starting()
    return new Promise((resolve) => {
      respond = resolve
    })
  })
  const controller = new AbortController()
  const pending = connectTransport("pc", controller.signal)
  const rejected = assert.rejects(pending, { name: "AbortError" })
  await settle()
  t.mock.timers.tick(1000)
  await settle()
  controller.abort()
  assert.equal(FakePeerConnection.last.closed, true)
  respond(answer())
  await rejected
  assert.equal(requests.filter((request) => request.method === "DELETE").length, 1)
})

test("adapter authenticates offers, retries, observation, settings, stats and teardown without capabilities", async (t) => {
  class Events extends EventTarget {
    close() {}
  }
  const previousEvents = globalThis.EventSource
  globalThis.EventSource = Events
  t.after(() => {
    globalThis.EventSource = previousEvents
  })
  let offers = 0
  const requests = []
  const request = async (url, init = {}) => {
    requests.push({ url: String(url), method: init.method ?? "GET", init })
    if (String(url).endsWith("/offer")) {
      if (++offers === 1)
        return new Response("waiting", { status: 503, headers: { "Retry-After": "1" } })
      return answer()
    }
    if (init.method === "DELETE") return new Response(null, { status: 204 })
    return Response.json({ state: "active", settings: { width: 1920 } })
  }
  // No global HTTP path may bypass the adapter.
  stubFetch(t, () => {
    throw new Error("Unauthenticated request")
  })
  const connection = await connectHttpSession(
    new URL("http://pc/offer"),
    new AbortController().signal,
    undefined,
    { request, observeSession: true },
  )
  await connection.getStreamInfo()
  await connection.updateStreamSettings({ framerate: 30 })
  await connection.getEncodingStats()
  connection.close()
  assert.deepEqual(
    requests.map((r) => r.method),
    ["POST", "POST", "GET", "GET", "PATCH", "GET", "DELETE"],
  )
  assert.equal(requests.at(-1).init.keepalive, true)
  assert.equal(requests.at(-2).url, "http://pc/sessions/abc/stats")
})

test("cancelled adapter offer uses its authenticated request for late successful cleanup", async (t) => {
  stubFetch(t, () => {
    throw new Error("Unauthenticated request")
  })
  const controller = new AbortController()
  let resolveOffer
  const offered = new Promise((resolve) => {
    resolveOffer = resolve
  })
  const requests = []
  const request = async (url, init) => {
    requests.push({ url: String(url), init })
    if (init.method === "POST") return offered
    return new Response(null, { status: 204 })
  }
  const pending = connectHttpSession(new URL("http://pc/offer"), controller.signal, undefined, {
    request,
  })
  while (!requests.length) await new Promise((r) => setImmediate(r))
  controller.abort()
  resolveOffer(answer())
  await assert.rejects(pending, { name: "AbortError" })
  assert.equal(requests.length, 2)
  assert.equal(requests[1].url, "http://pc/sessions/abc")
  assert.equal(requests[1].init.method, "DELETE")
})

test("adapter observes an immediately ended session without capabilities or deleting a replacement", async (t) => {
  class Events extends EventTarget {
    close() {}
  }
  const previousEvents = globalThis.EventSource
  globalThis.EventSource = Events
  t.after(() => {
    globalThis.EventSource = previousEvents
  })
  const methods = []
  const request = async (url, init = {}) => {
    methods.push(init.method ?? "GET")
    if (init.method === "POST") return answer()
    return Response.json({ sessionId: "abc", state: "ended", reason: "replaced" })
  }
  await assert.rejects(
    connectHttpSession(new URL("http://pc/offer"), new AbortController().signal, undefined, {
      request,
      observeSession: true,
    }),
    (error) => error.session.reason === "replaced",
  )
  assert.deepEqual(methods, ["POST", "GET"])
})

test("session URL validation runs before observation and late cleanup", async () => {
  const controller = new AbortController()
  const requests = []
  const request = async (url) => {
    requests.push(String(url))
    controller.abort()
    return new Response("answer", {
      status: 201,
      headers: { Location: "https://untrusted.invalid/sessions/evil" },
    })
  }
  await assert.rejects(
    connectHttpSession(new URL("http://pc/offer"), controller.signal, undefined, {
      request,
      observeSession: true,
      validateSessionUrl(url) {
        if (url.origin !== "http://pc") throw new Error("Untrusted session")
      },
    }),
  )
  assert.deepEqual(requests, ["http://pc/offer"])
})
