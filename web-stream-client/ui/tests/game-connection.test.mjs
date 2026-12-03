import assert from "node:assert/strict"
import test from "node:test"
import { connectToGame } from "../src/lib/game-connection.ts"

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

test("uses same-origin signaling and relay-only ICE for a game launch", async (t) => {
  const playerOrigin = "http://localhost:5180"
  globalThis.window = { location: { origin: playerOrigin } }
  t.after(() => delete globalThis.window)
  const instance = "d2379bc0-b611-44aa-8ce0-d1e9bc997b77"
  const stream = `${playerOrigin}/api/games/instances/${instance}/stream`
  const iceServers = [{ urls: "turn:172.30.42.2:3478", username: "test", credential: "test" }]
  const requests = stubFetch(t, (request) => {
    if (request.url === `${stream}/ice`) return Response.json({ iceServers })
    if (request.url === `${stream}/status`) return new Response(null, { status: 410 })
    return agent(request)
  })
  const signal = new AbortController().signal
  const connection = await connectToGame(instance, signal)
  assert.deepEqual(FakePeerConnection.last.configuration, {
    iceServers,
    iceTransportPolicy: "relay",
  })
  assert.deepEqual(
    requests.map((request) => request.url),
    [`${stream}/ice`, `${stream}/offer`],
  )
  assert.equal(await connection.isAvailable(signal), false)
  assert.equal(requests[2].init.signal, signal)
})

test("retries with new TURN credentials after a candidate-free offer", async (t) => {
  globalThis.window = { location: { origin: "http://localhost:5180" } }
  t.after(() => delete globalThis.window)
  const peers = []
  const offer = FakePeerConnection.prototype.createOffer
  t.mock.method(FakePeerConnection.prototype, "createOffer", async function () {
    peers.push(this)
    if (peers.length === 1) return { type: "offer", sdp: "v=0\r\n" }
    return offer.call(this)
  })
  let issued = 0
  const requests = stubFetch(t, (request) => {
    if (request.url.endsWith("/ice"))
      return Response.json({
        iceServers: [{ urls: "turn:172.30.42.2:3478", credential: String(++issued) }],
      })
    return agent(request)
  })

  const connection = await connectToGame("game-instance", new AbortController().signal)
  assert.equal(peers[0].closed, true)
  assert.equal(peers[1], connection.peerConnection)
  assert.equal(peers[1].configuration.iceServers[0].credential, "2")
  assert.deepEqual(
    requests.map(({ url }) => new URL(url).pathname.split("/").at(-1)),
    ["ice", "ice", "offer"],
  )
})

test("closes a failed relayed handshake before reconnecting", async (t) => {
  globalThis.window = { location: { origin: "http://localhost:5180" } }
  t.after(() => delete globalThis.window)
  const attempts = []
  const setAnswer = FakePeerConnection.prototype.setRemoteDescription
  t.mock.method(FakePeerConnection.prototype, "setRemoteDescription", async function (description) {
    attempts.push(this)
    if (attempts.length === 1) this.connectionState = "failed"
    return setAnswer.call(this, description)
  })
  const requests = stubFetch(t, (request) =>
    request.url.endsWith("/ice") ? Response.json({ iceServers: [] }) : agent(request),
  )

  const connection = await connectToGame("game-instance", new AbortController().signal)
  assert.equal(attempts[0].closed, true)
  assert.equal(connection.peerConnection, attempts[1])
  assert.deepEqual(
    requests.map(({ method }) => method),
    ["GET", "POST", "DELETE", "GET", "POST"],
  )
})

test("authorization failures do not trigger a fresh TURN attempt", async (t) => {
  globalThis.window = { location: { origin: "http://localhost:5180" } }
  t.after(() => delete globalThis.window)
  const requests = stubFetch(t, () => Response.json({ error: "Not authorized" }, { status: 403 }))
  await assert.rejects(
    connectToGame("game-instance", new AbortController().signal),
    /Not authorized/,
  )
  assert.equal(requests.length, 1)
})

test("telemetry is enabled only for an opted-in same-origin session", async (t) => {
  const origin = "http://localhost:5180"
  globalThis.window = { location: { origin } }
  t.after(() => delete globalThis.window)
  const requests = stubFetch(t, (request) => {
    if (request.url.endsWith("/ice")) return Response.json({ iceServers: [] })
    if (request.url.endsWith("/offer"))
      return new Response("answer-sdp", {
        status: 201,
        headers: { Location: "/sessions/abc", "Game-Stream-Telemetry": "1" },
      })
    return new Response(null, { status: 204 })
  })
  const connection = await connectToGame("instance", new AbortController().signal)
  await connection.reportTelemetry({ fps: 60 }, new AbortController().signal)
  assert.equal(requests.at(-1).url, `${origin}/sessions/abc/telemetry`)
  assert.deepEqual(JSON.parse(requests.at(-1).init.body), { fps: 60 })
  connection.close()
})

test("an external session cannot receive same-origin game telemetry", async (t) => {
  globalThis.window = { location: { origin: "http://localhost:5180" } }
  t.after(() => delete globalThis.window)
  stubFetch(t, (request) => {
    if (request.url.endsWith("/ice")) return Response.json({ iceServers: [] })
    if (request.url.endsWith("/offer"))
      return new Response("answer-sdp", {
        status: 201,
        headers: { Location: "http://other-host/sessions/abc", "Game-Stream-Telemetry": "1" },
      })
    return new Response(null, { status: 204 })
  })
  const connection = await connectToGame("instance", new AbortController().signal)
  assert.equal(connection.reportTelemetry, undefined)
  connection.close()
})
