import { receivePhonePairing, type PhonePairing } from "./phone-controller.ts"
// WebRTC connection to a streamer agent. Plain TypeScript, kept outside React's render cycle.

import { receiveControllerProfile, type ControllerProfileClient } from "./controller-profile.ts"
import { receiveGamingMouseState, type GamingMouse } from "./gaming-mouse.ts"

import { observeSession } from "./session-lifecycle.ts"
import type { ActiveSession, StreamerAgentCapabilities, SessionEnded } from "./protocol.ts"
export type { EncoderOption } from "./protocol.ts"

const DEFAULT_STREAMER_AGENT_PORT = 8080
const ICE_GATHERING_TIMEOUT_MS = 5000
const RELAY_GATHERING_TIMEOUT_MS = 10000

export class RelayConnectionError extends Error {}

export interface StreamerAgentConnection {
  peerConnection: RTCPeerConnection
  /** Receives the remote desktop video track once media starts flowing. */
  stream: MediaStream
  /** Reliable, ordered channel for mouse and keyboard input (see `input-sender.ts`). */
  input: RTCDataChannel
  gamingMouse: GamingMouse
  controller?: ControllerProfileClient
  phonePairing?: PhonePairing
  /** Fetches the source resolution and current stream settings. */
  getStreamInfo: () => Promise<StreamInfo>
  getEncodingStats: (signal?: AbortSignal) => Promise<EncodingStats>
  reportTelemetry?: (sample: ViewerTelemetry, signal: AbortSignal) => Promise<void>
  /** Changes stream settings while streaming; omitted fields keep their value. */
  updateStreamSettings: (update: Partial<StreamSettings>) => Promise<StreamInfo>
  /** Closes the connection and tells the streamer agent to stop streaming. */
  close: () => void
  /** Optional application liveness check used by the game-service adapter. */
  isAvailable?: (signal: AbortSignal) => Promise<boolean>
  capabilities?: StreamerAgentCapabilities
  subscribeSessionEnded?: (listener: (ended: SessionEnded) => void) => () => void
  checkSessionStatus?: () => Promise<void>
}

export interface Resolution {
  width: number
  height: number
}

/** The source scaled to the given height, keeping its aspect ratio. */
export function scaleToHeight(source: Resolution, height: number): Resolution {
  // The encoder needs even dimensions.
  return { width: Math.round((height * source.width) / source.height / 2) * 2, height }
}

export interface ViewerTelemetry {
  fps?: number
  droppedFrames?: number
  rttMs?: number
  lossPercent?: number
}

export interface EncodingStats {
  totalEncodeTimeMs: number
  framesEncoded: number
}

export interface StreamSettings extends Resolution {
  framerate: number
  bitrateKbps: number
  /** Id of an encoder from `StreamInfo.encoders`. */
  encoder: string
}

export type StreamInfo = ActiveSession

/** The most the streamer agent allows. `resolution` is the source, or scaled down to the streamer agent's limit. */
export interface StreamLimits {
  resolution: Resolution
  framerate: number
  bitrateKbps: number
}

/** Turns user input like "192.168.1.20" or "pc.local:9000" into the streamer agent's base URL. */
export function parseStreamerAgentAddress(address: string): URL {
  const trimmed = address.trim()
  const withScheme = /^https?:\/\//.test(trimmed) ? trimmed : `http://${trimmed}`
  const url = new URL(withScheme)
  // URL drops a port equal to the scheme's default (":80" for http), so check what was typed.
  const authority = withScheme.replace(/^https?:\/\//, "").split(/[/?#]/)[0]
  if (!/:\d+$/.test(authority)) url.port = String(DEFAULT_STREAMER_AGENT_PORT)
  return url
}

/**
 * Connects to the streamer agent with WHEP-style signaling: POST the complete offer
 * (non-trickle ICE), answered with the streamer agent's SDP and a session URL for ending it.
 * Retries source-initialization responses for up to 90 seconds using the same offer.
 * Aborting `signal` cancels the attempt and ends any session it already started.
 */
export async function connectToStreamerAgent(
  address: string,
  signal: AbortSignal,
): Promise<StreamerAgentConnection> {
  const capabilities = await getStreamerAgentCapabilities(address, signal)
  signal.throwIfAborted()
  return connectHttpSession(
    new URL("/offer", parseStreamerAgentAddress(address)),
    signal,
    undefined,
    {
      capabilities,
      phonePairing: true,
    },
  )
}

/** Reads cached device support, allowing time for a 60-second authorization attempt. */
export async function getStreamerAgentCapabilities(
  address: string,
  signal?: AbortSignal,
): Promise<StreamerAgentCapabilities> {
  signal?.throwIfAborted()
  const response = await fetch(new URL("/capabilities", parseStreamerAgentAddress(address)), {
    signal: signal
      ? AbortSignal.any([signal, AbortSignal.timeout(90000)])
      : AbortSignal.timeout(90000),
  })
  if (!response.ok)
    throw new Error(
      (await response.text()) || `The streamer agent responded with ${response.status}.`,
    )
  return response.json()
}

export async function connectHttpSession(
  offerUrl: URL,
  signal: AbortSignal,
  configuration?: RTCConfiguration,
  options: {
    telemetryUrl?: (sessionUrl: URL | null, response: Response) => URL | undefined
    capabilities?: StreamerAgentCapabilities
    /** Adapter-owned authentication and URL validation, including late cleanup. */
    request?: typeof fetch
    observeSession?: boolean
    phonePairing?: boolean
    /** Validate before HTTP cleanup or SSE observation follows a returned Location. */
    validateSessionUrl?: (url: URL) => void
  } = {},
): Promise<StreamerAgentConnection> {
  const request = options.request ?? fetch
  const relayOnly = configuration?.iceTransportPolicy === "relay"
  const peerConnection = new RTCPeerConnection(configuration)
  const stream = new MediaStream()
  let sessionUrl: URL | null = null
  let closed = false
  let sessionEnded = false
  const lifetime = new AbortController()
  let pairing: ReturnType<typeof receivePhonePairing> | undefined
  let lifecycle: ReturnType<typeof observeSession> | undefined
  const close = () => {
    if (!closed) {
      closed = true
      signal.removeEventListener("abort", close)
      lifecycle?.close()
      lifetime.abort()
      // Release before closing the channel; the streamer agent also releases input on teardown.
      try {
        if (input.readyState === "open") input.send(JSON.stringify({ type: "releaseAll" }))
      } catch {
        // A channel can close between checking its state and sending.
      }
      gamingMouse.dispose()
      controller.dispose()
      pairing?.dispose()
      peerConnection.ontrack = null
      peerConnection.close()
      stream.getTracks().forEach((track) => track.stop())
    }
    // An offer already sent may return a session URL after cancellation.
    if (sessionUrl && !sessionEnded) {
      sessionEnded = true
      endSession(sessionUrl, request)
    }
  }

  peerConnection.addTransceiver("video", { direction: "recvonly" })
  // Audio follows video to match the streamer agent's webrtcbin pad ordering.
  peerConnection.addTransceiver("audio", { direction: "recvonly" })
  peerConnection.ontrack = (event) => stream.addTrack(event.track)
  // Created before the offer so the SDP negotiates the data channel along with the video.
  const input = peerConnection.createDataChannel("input")
  const gamingMouse = receiveGamingMouseState(input)
  const controller = receiveControllerProfile(input)
  signal.addEventListener("abort", close, { once: true })

  try {
    signal.throwIfAborted()
    await peerConnection.setLocalDescription(await peerConnection.createOffer())
    await waitForIceGathering(
      peerConnection,
      relayOnly ? RELAY_GATHERING_TIMEOUT_MS : ICE_GATHERING_TIMEOUT_MS,
      signal,
    )
    // A new session would replace whichever viewer the streamer agent has now, so don't start one if cancelled.
    signal.throwIfAborted()

    const offer = peerConnection.localDescription!.sdp
    if (relayOnly && !/^a=candidate:[^\r\n]+ typ relay(?=\s|$)/m.test(offer)) {
      throw new RelayConnectionError(
        "Couldn't get a TURN relay candidate. Try opening the stream again.",
      )
    }

    const response = await postOffer(offerUrl, offer, signal, request).catch((error) => {
      if (relayOnly) throw new RelayConnectionError(error.message)
      throw error
    })
    if (response.ok) {
      const location = response.headers.get("Location")
      const returnedUrl = location ? new URL(location, offerUrl) : null
      if (returnedUrl) options.validateSessionUrl?.(returnedUrl)
      sessionUrl = returnedUrl
    }
    signal.throwIfAborted()
    const answer = await response.text()
    if (!response.ok) {
      if (relayOnly && response.status >= 502 && response.status <= 504) {
        throw new RelayConnectionError("The streamer agent couldn't set up the stream. Try again.")
      }
      throw new Error(answer || `The streamer agent responded with ${response.status}.`)
    }

    const telemetryUrl = options.telemetryUrl?.(sessionUrl, response)
    if (sessionUrl && options.phonePairing) {
      pairing = receivePhonePairing(input, sessionUrl, relayOnly, request)
    }
    await peerConnection.setRemoteDescription({ type: "answer", sdp: answer })
    signal.throwIfAborted()

    if (options.capabilities || options.observeSession) {
      if (!sessionUrl) throw new Error("The streamer agent didn't return a session URL.")
      lifecycle = observeSession(
        sessionUrl,
        () => {
          sessionEnded = true
          close()
        },
        request,
      )
      await lifecycle.read()
      signal.throwIfAborted()
    }

    // Concurrent requests can reach the streamer agent and resolve out of order, so an older reply could
    // overwrite a newer setting. Sending one at a time keeps both in the order the user chose.
    let lastRequest: Promise<unknown> = Promise.resolve()
    const queuedSessionRequest = (init: RequestInit) => {
      const pendingRequest = lastRequest.then(() => {
        lifetime.signal.throwIfAborted()
        return lifecycle
          ? lifecycle.read({ ...init, signal: lifetime.signal })
          : sessionRequest<StreamInfo>(sessionUrl, { ...init, signal: lifetime.signal }, request)
      })
      lastRequest = pendingRequest.catch(() => {})
      return pendingRequest
    }

    return {
      peerConnection,
      phonePairing: pairing?.client,
      stream,
      input,
      gamingMouse,
      controller,
      capabilities: options.capabilities,
      subscribeSessionEnded: lifecycle?.subscribe,
      checkSessionStatus: lifecycle?.checkStatus,
      getStreamInfo: () => queuedSessionRequest({ method: "GET" }),
      reportTelemetry:
        telemetryUrl &&
        (async (sample, signal) => {
          await request(telemetryUrl, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify(sample),
            signal: AbortSignal.any([signal, lifetime.signal, AbortSignal.timeout(750)]),
          })
        }),
      getEncodingStats: (signal) =>
        sessionRequest<EncodingStats>(
          sessionUrl ? new URL(`${sessionUrl.href}/stats`) : null,
          {
            signal: signal ? AbortSignal.any([signal, lifetime.signal]) : lifetime.signal,
          },
          request,
        ),
      updateStreamSettings: (update) =>
        queuedSessionRequest({
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(update),
        }),
      close,
    }
  } catch (error) {
    close()
    signal.throwIfAborted()
    throw error
  }
}

async function sessionRequest<T = StreamInfo>(
  sessionUrl: URL | null,
  init: RequestInit,
  request: typeof fetch,
): Promise<T> {
  if (!sessionUrl) throw new Error("The streamer agent didn't return a session URL.")
  let response: Response
  try {
    response = await request(sessionUrl, init)
  } catch {
    throw new Error("Couldn't reach the streamer agent.")
  }
  if (response.status === 404) throw new Error("The stream session has ended.")
  if (!response.ok)
    throw new Error(
      (await response.text()) || `The streamer agent responded with ${response.status}.`,
    )
  return response.json()
}

function endSession(sessionUrl: URL | null, request: typeof fetch) {
  // keepalive lets the request finish even when the page is being closed.
  if (sessionUrl)
    request(sessionUrl, {
      method: "DELETE",
      keepalive: true,
      signal: AbortSignal.timeout(3000),
    }).catch(() => {})
}

// Keep the same peer/offer while the source initializes. No session exists on a retryable
// response; successful late replies still reach the caller so cancellation can DELETE them.
async function postOffer(
  offerUrl: URL,
  sdp: string,
  signal: AbortSignal,
  request: typeof fetch,
): Promise<Response> {
  const deadline = Date.now() + 90000
  const timeoutMessage =
    "The capture source did not become ready within 90 seconds. Try opening the stream again."
  while (true) {
    signal.throwIfAborted()
    if (Date.now() >= deadline) throw new Error(timeoutMessage)
    let response: Response
    try {
      response = await request(offerUrl, {
        method: "POST",
        headers: { "Content-Type": "application/sdp" },
        body: sdp,
      })
    } catch (error) {
      if (error instanceof TypeError && /fetch|network|load/i.test(error.message)) {
        throw new Error(
          `Couldn't reach the streamer agent at ${offerUrl.host}. Check the address and that the streamer agent is running.`,
          { cause: error },
        )
      }
      if (error instanceof Error) throw error
      throw new Error(`Couldn't reach the streamer agent at ${offerUrl.host}.`)
    }
    if (response.status !== 503 || response.headers.get("Retry-After") !== "1") return response
    await response.text()
    signal.throwIfAborted()
    if (Date.now() >= deadline) {
      throw new Error(timeoutMessage)
    }
    await waitForCaptureRetry(Math.min(1000, deadline - Date.now()), signal)
  }
}

function waitForCaptureRetry(delay: number, signal: AbortSignal): Promise<void> {
  signal.throwIfAborted()
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      signal.removeEventListener("abort", abort)
      resolve()
    }, delay)
    function abort() {
      clearTimeout(timer)
      reject(signal.reason)
    }
    signal.addEventListener("abort", abort, { once: true })
  })
}

export function waitForIceGathering(
  peerConnection: RTCPeerConnection,
  timeoutMs: number,
  signal: AbortSignal,
): Promise<void> {
  signal.throwIfAborted()
  return new Promise((resolve, reject) => {
    if (peerConnection.iceGatheringState === "complete") return resolve()

    const timeout = setTimeout(done, timeoutMs)
    function onChange() {
      if (peerConnection.iceGatheringState === "complete") done()
    }
    peerConnection.addEventListener("icegatheringstatechange", onChange)
    const onAbort = () => {
      clearTimeout(timeout)
      peerConnection.removeEventListener("icegatheringstatechange", onChange)
      reject(signal.reason)
    }
    signal.addEventListener("abort", onAbort, { once: true })

    function done() {
      clearTimeout(timeout)
      signal.removeEventListener("abort", onAbort)
      peerConnection.removeEventListener("icegatheringstatechange", onChange)
      resolve()
    }
  })
}
