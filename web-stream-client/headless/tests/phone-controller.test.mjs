import assert from "node:assert/strict"
import { afterEach, beforeEach, mock, test } from "node:test"
import { connectHttpSession, connectPhoneController } from "@kumori/web-stream-client"

const originalPeerConnection = globalThis.RTCPeerConnection
const originalMediaStream = globalThis.MediaStream
const originalFetch = globalThis.fetch

class FakeDataChannel extends EventTarget {
  readyState = "connecting"
  bufferedAmount = 0
  messages = []
  closed = false
  throwOnSend = false

  constructor(label) {
    super()
    this.label = label
  }

  send(data) {
    if (this.throwOnSend) throw new Error("Channel write failed")
    this.messages.push(JSON.parse(data))
  }

  close() {
    if (this.closed) return
    this.closed = true
    this.readyState = "closed"
    this.dispatchEvent(new Event("close"))
  }

  open() {
    this.readyState = "open"
    this.dispatchEvent(new Event("open"))
  }

  receive(message) {
    this.dispatchEvent(new MessageEvent("message", { data: JSON.stringify(message) }))
  }
}

class FakePeerConnection extends EventTarget {
  iceGatheringState = "complete"
  connectionState = "new"
  localDescription = null
  remoteDescription = null
  closed = false
  channels = []

  addTransceiver() {}

  createDataChannel(label) {
    const channel = new FakeDataChannel(label)
    this.channels.push(channel)
    return channel
  }

  async createOffer() {
    return {
      type: "offer",
      sdp: "v=0\r\nm=application 9 UDP/DTLS/SCTP webrtc-datachannel\r\na=candidate:1 1 udp 1 127.0.0.1 3478 typ relay\r\n",
    }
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
  }
}

beforeEach(() => {
  mock.timers.enable({ apis: ["setTimeout", "setInterval"] })
  globalThis.MediaStream = class {
    getTracks() {
      return []
    }
  }
})

afterEach(() => {
  mock.timers.reset()
  globalThis.RTCPeerConnection = originalPeerConnection
  globalThis.MediaStream = originalMediaStream
  globalThis.fetch = originalFetch
})

test("connectPhoneController settles immediately when peer fails or channel closes before companionReady", async () => {
  for (const mode of ["peer-failed", "channel-closed"]) {
    let peer
    globalThis.RTCPeerConnection = class extends FakePeerConnection {
      constructor() {
        super()
        peer = this
      }
      async setRemoteDescription(description) {
        await super.setRemoteDescription(description)
        queueMicrotask(() => {
          if (mode === "peer-failed") {
            this.connectionState = "failed"
            this.dispatchEvent(new Event("connectionstatechange"))
          } else {
            this.channels[0].close()
          }
        })
      }
    }
    globalThis.fetch = async () =>
      new Response("v=0\r\nm=application 9 UDP/DTLS/SCTP webrtc-datachannel\r\n", { status: 201 })

    let closedCount = 0
    await assert.rejects(
      connectPhoneController(
        new URL("http://127.0.0.1:8080/sessions/0123456789abcdef0123456789abcdef/controller/offer"),
        "0123456789abcdef0123456789abcdef",
        undefined,
        new AbortController().signal,
        () => {
          closedCount += 1
        },
      ),
      /controller connection ended/,
    )
    assert.equal(closedCount, 1)
    assert.equal(peer.closed, true)
  }
})

test("connectPhoneController closes cleanly if heartbeat ping send throws", async () => {
  let peer
  globalThis.RTCPeerConnection = class extends FakePeerConnection {
    constructor() {
      super()
      peer = this
    }
    async setRemoteDescription(description) {
      await super.setRemoteDescription(description)
      queueMicrotask(() => {
        const channel = this.channels[0]
        channel.open()
        channel.receive({ type: "companionReady" })
      })
    }
  }
  globalThis.fetch = async () =>
    new Response("v=0\r\nm=application 9 UDP/DTLS/SCTP webrtc-datachannel\r\n", { status: 201 })

  let closedCount = 0
  const connection = await connectPhoneController(
    new URL("http://127.0.0.1:8080/sessions/0123456789abcdef0123456789abcdef/controller/offer"),
    "0123456789abcdef0123456789abcdef",
    undefined,
    new AbortController().signal,
    () => {
      closedCount += 1
    },
  )
  peer.channels[0].throwOnSend = true
  mock.timers.tick(400)
  assert.equal(closedCount, 1)
  assert.equal(peer.closed, true)
  connection.close()
})

test("connectHttpSession attaches phonePairing before remote description so early companionStatus is not missed", async () => {
  let peer
  globalThis.RTCPeerConnection = class extends FakePeerConnection {
    constructor() {
      super()
      peer = this
    }
    async setRemoteDescription(description) {
      await super.setRemoteDescription(description)
      const input = this.channels[0]
      input.open()
      // Simulate agent delivering companionStatus immediately upon input channel open,
      // before session info / lifecycle.read() finishes.
      input.receive({ type: "companionStatus", connected: true, generation: 1 })
    }
  }
  const request = async (url, init) => {
    if (init?.method === "POST") {
      return new Response("v=0\r\n", {
        status: 201,
        headers: {
          Location: "/api/v1/workloads/w1/stream/sessions/0123456789abcdef0123456789abcdef",
        },
      })
    }
    return new Response(JSON.stringify({ state: "active", controllerCompanion: true }), {
      status: 200,
      headers: { "Content-Type": "application/json" },
    })
  }

  const connection = await connectHttpSession(
    new URL("https://desk.example/api/v1/workloads/w1/stream/offer"),
    new AbortController().signal,
    { iceTransportPolicy: "relay" },
    { request, phonePairing: true },
  )
  assert.equal(connection.phonePairing?.getSnapshot(), true)

  peer.channels[0].receive({ type: "companionStatus", connected: false, generation: 2 })
  assert.equal(connection.phonePairing?.getSnapshot(), false)
  assert.deepEqual(peer.channels[0].messages.at(-1), { type: "companionResume", generation: 2 })
  connection.close()
})
