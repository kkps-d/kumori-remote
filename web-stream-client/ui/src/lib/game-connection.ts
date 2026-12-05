import {
  connectHttpSession,
  RelayConnectionError,
  type StreamerAgentConnection,
} from "@kumori/web-stream-client"

const GAME_CONNECTION_TIMEOUT_MS = 12000

export async function connectToGame(
  instanceId: string,
  signal: AbortSignal,
): Promise<StreamerAgentConnection> {
  const base = new URL(
    `/api/games/instances/${encodeURIComponent(instanceId)}/stream/`,
    window.location.origin,
  )
  try {
    return await openGameViewer(base, signal)
  } catch (error) {
    signal.throwIfAborted()
    if (!(error instanceof RelayConnectionError)) throw error
    return openGameViewer(base, signal)
  }
}

async function openGameViewer(base: URL, signal: AbortSignal): Promise<StreamerAgentConnection> {
  const response = await fetch(new URL("ice", base), { signal }).catch(() => {
    throw new RelayConnectionError("Couldn't reach the game service.")
  })
  if (!response.ok) {
    const body = await response.json().catch(() => null)
    const message = typeof body?.error === "string" ? body.error : "Couldn't open the game stream."
    if (response.status === 503) throw new RelayConnectionError(message)
    throw new Error(message)
  }
  const { iceServers } = (await response.json()) as { iceServers: RTCIceServer[] }
  signal.throwIfAborted()
  const connection = await connectHttpSession(
    new URL("offer", base),
    signal,
    {
      iceServers,
      iceTransportPolicy: "relay",
    },
    {
      telemetryUrl(sessionUrl, response) {
        if (
          sessionUrl?.origin === window.location.origin &&
          response.headers.get("Game-Stream-Telemetry") === "1"
        )
          return new URL(`${sessionUrl.href}/telemetry`)
      },
    },
  )
  try {
    await waitForGameConnection(connection.peerConnection, signal)
  } catch (error) {
    connection.close()
    throw error
  }
  return {
    ...connection,
    async isAvailable(signal) {
      const status = await fetch(new URL("status", base), { signal })
      return ![401, 404, 410].includes(status.status)
    },
  }
}

function waitForGameConnection(peer: RTCPeerConnection, signal: AbortSignal): Promise<void> {
  signal.throwIfAborted()
  return new Promise((resolve, reject) => {
    const timer = setTimeout(
      () => finish(new RelayConnectionError("The TURN connection timed out. Try again.")),
      GAME_CONNECTION_TIMEOUT_MS,
    )

    function finish(error?: unknown) {
      clearTimeout(timer)
      peer.removeEventListener("connectionstatechange", onChange)
      signal.removeEventListener("abort", onAbort)
      if (error) reject(error)
      else resolve()
    }
    function onAbort() {
      finish(signal.reason)
    }
    function onChange() {
      if (peer.connectionState === "connected") finish()
      else if (peer.connectionState === "failed" || peer.connectionState === "closed") {
        finish(new RelayConnectionError("Couldn't connect through TURN. Try again."))
      }
    }
    signal.addEventListener("abort", onAbort, { once: true })
    peer.addEventListener("connectionstatechange", onChange)
    onChange()
  })
}
