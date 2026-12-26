import { receiveControllerProfile } from "./controller-profile.ts"
import { resetControllerSenders } from "./controller-sender.ts"
import { waitForIceGathering } from "./streamer-agent-connection.ts"

export interface ControllerInvite {
  token: string
  endpoint: URL
  relayed: boolean
}

export interface PhonePairing {
  getSnapshot: () => boolean
  subscribe: (listener: () => void) => () => void
  invite: () => Promise<ControllerInvite>
  revoke: () => Promise<void>
}

export function receivePhonePairing(
  channel: RTCDataChannel,
  endpoint: URL,
  relayed: boolean,
  request: typeof fetch,
) {
  let connected = false
  const listeners = new Set<() => void>()
  let pending: ((message: { token?: string; error?: string }) => void) | undefined
  const send = (message: object) => {
    if (channel.readyState !== "open") throw new Error("The viewer input connection is closed.")
    channel.send(JSON.stringify(message))
  }
  const onMessage = (event: MessageEvent) => {
    if (typeof event.data !== "string") return
    let message
    try {
      message = JSON.parse(event.data)
    } catch {
      return
    }
    if (message?.type === "companionInvite" && !relayed) pending?.(message)
    if (message?.type !== "companionStatus" || typeof message.connected !== "boolean") return
    resetControllerSenders(channel)
    if (!message.connected && channel.readyState === "open") {
      send({ type: "companionResume", generation: message.generation })
    }
    connected = message.connected
    listeners.forEach((listener) => listener())
  }
  channel.addEventListener("message", onMessage)
  const manage = new URL(`${endpoint.href}/controller`)
  const client: PhonePairing = {
    getSnapshot: () => connected,
    subscribe(listener) {
      listeners.add(listener)
      return () => listeners.delete(listener)
    },
    async invite() {
      let token
      if (relayed) {
        const response = await request(manage, {
          method: "POST",
          signal: AbortSignal.timeout(10000),
        })
        if (!response.ok) throw new Error(await response.text())
        const responseBody = await response.json()
        token = responseBody.token
      } else {
        if (pending) throw new Error("Already creating a pairing link.")
        token = await new Promise<string>((resolve, reject) => {
          const timer = setTimeout(() => {
            pending = undefined
            reject(new Error("The agent did not issue a pairing link."))
          }, 5000)
          pending = (message) => {
            clearTimeout(timer)
            pending = undefined
            if (message.token) resolve(message.token)
            else reject(new Error(message.error ?? "Controller pairing is unavailable."))
          }
          try {
            send({ type: "companionInvite" })
          } catch (error) {
            clearTimeout(timer)
            pending = undefined
            reject(error)
          }
        })
      }
      if (typeof token !== "string" || !/^[a-f0-9]{32}$/.test(token))
        throw new Error("Invalid pairing link.")
      return { token, endpoint, relayed }
    },
    async revoke() {
      if (relayed) {
        const response = await request(manage, {
          method: "DELETE",
          signal: AbortSignal.timeout(10000),
        })
        if (!response.ok) throw new Error(await response.text())
      } else {
        send({ type: "companionRevoke" })
      }
    },
  }
  return {
    client,
    dispose() {
      channel.removeEventListener("message", onMessage)
      pending?.({ error: "The viewer connection ended." })
      listeners.clear()
    },
  }
}

export async function connectPhoneController(
  offerUrl: URL,
  token: string,
  configuration: RTCConfiguration | undefined,
  signal: AbortSignal,
  onClosed: () => void,
) {
  const peer = new RTCPeerConnection(configuration)
  const input = peer.createDataChannel("controller")
  const profile = receiveControllerProfile(input)
  let closed = false
  let lastPong = performance.now()
  let markReady!: () => void
  const ready = new Promise<void>((resolve) => {
    markReady = resolve
  })
  const close = () => {
    if (closed) return
    closed = true
    markReady()
    clearInterval(heartbeat)
    profile.dispose()
    peer.close()
    signal.removeEventListener("abort", close)
    onClosed()
  }
  const heartbeat = setInterval(() => {
    if (input.readyState !== "open") return
    if (performance.now() - lastPong > 2500 || input.bufferedAmount > 16384) {
      close()
      return
    }
    try {
      input.send('{"type":"companionPing"}')
    } catch {
      close()
    }
  }, 400)
  signal.addEventListener("abort", close, { once: true })
  input.addEventListener("close", close)
  peer.addEventListener("connectionstatechange", () => {
    if (peer.connectionState === "failed") close()
  })
  input.addEventListener("open", () => {
    lastPong = performance.now()
  })
  input.addEventListener("message", (event) => {
    if (typeof event.data !== "string") return
    try {
      switch (JSON.parse(event.data)?.type) {
        case "companionReady":
          markReady()
          break
        case "companionPong":
          lastPong = performance.now()
          break
      }
    } catch {
      // Only JSON control messages are relevant.
    }
  })
  const relay = configuration?.iceTransportPolicy === "relay"
  try {
    signal.throwIfAborted()
    await peer.setLocalDescription(await peer.createOffer())
    await waitForIceGathering(peer, relay ? 10000 : 5000, signal)
    const sdp = peer.localDescription!.sdp
    if (relay && !/^a=candidate:[^\r\n]+ typ relay(?=\s|$)/m.test(sdp))
      throw new Error("Couldn't get a TURN relay candidate.")
    const response = await fetch(offerUrl, {
      method: "POST",
      credentials: "omit",
      redirect: "error",
      headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/sdp" },
      body: sdp,
      signal: AbortSignal.any([signal, AbortSignal.timeout(35000)]),
    })
    if (!response.ok) {
      if (response.status === 404) throw new Error("This pairing link expired or was already used.")
      if (response.status === 409)
        throw new Error("A phone controller is already connected or pairing was cancelled.")
      throw new Error("Could not pair with the game stream.")
    }
    await peer.setRemoteDescription({ type: "answer", sdp: await response.text() })
    const timeout = AbortSignal.any([signal, AbortSignal.timeout(15000)])
    timeout.throwIfAborted()
    await new Promise<void>((resolve, reject) => {
      const onAbort = () => reject(timeout.reason)
      timeout.addEventListener("abort", onAbort, { once: true })
      void ready.then(() => {
        timeout.removeEventListener("abort", onAbort)
        resolve()
      })
    })
    if (closed) throw new Error("The controller connection ended.")
    return { input, profile, close }
  } catch (error) {
    close()
    throw error
  }
}
