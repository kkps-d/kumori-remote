import { SessionEndedError, type SessionEnded } from "./protocol.ts"
import {
  connectToStreamerAgent,
  type StreamerAgentConnection,
} from "./streamer-agent-connection.ts"

export type StreamClientState =
  | { status: "idle" }
  | { status: "ended"; address?: string; reason?: SessionEnded["reason"] }
  | { status: "connecting"; address: string; connection?: StreamerAgentConnection }
  | { status: "connected"; address: string; connection: StreamerAgentConnection }
  | { status: "reconnecting"; address: string; connection: StreamerAgentConnection }
  | { status: "failed"; address: string; error: string }

export type OpenConnection = (
  target: string,
  signal: AbortSignal,
) => Promise<StreamerAgentConnection>

/** Owns one connection at a time. Targets are interpreted by the supplied connector. */
export function createStreamClient({
  openConnection = connectToStreamerAgent,
}: { openConnection?: OpenConnection } = {}) {
  let state: StreamClientState = { status: "idle" }
  let connection: StreamerAgentConnection | undefined
  let attempt: AbortController | undefined
  let disposed = false
  const listeners = new Set<() => void>()

  function update(next: StreamClientState) {
    state = next
    for (const listener of listeners) listener()
  }

  function closeConnection() {
    attempt?.abort()
    attempt = undefined
    const previous = connection
    connection = undefined
    previous?.close()
  }

  async function connect(address: string) {
    if (disposed) throw new Error("The stream client has been disposed.")
    closeConnection()
    const current = new AbortController()
    attempt = current
    update({ status: "connecting", address })
    let opened: StreamerAgentConnection
    try {
      current.signal.throwIfAborted()
      opened = await openConnection(address, current.signal)
    } catch (error) {
      if (current.signal.aborted) return
      closeConnection()
      if (error instanceof SessionEndedError) {
        update({ status: "ended", address, reason: error.session.reason })
      } else {
        update({
          status: "failed",
          address,
          error: error instanceof Error ? error.message : String(error),
        })
      }
      return
    }
    if (current.signal.aborted) {
      opened.close()
      return
    }
    connection = opened
    const { peerConnection } = opened
    let reconnectTimeout: ReturnType<typeof setTimeout> | undefined
    let statusTimer: ReturnType<typeof setTimeout> | undefined
    const fail = () => {
      if (current.signal.aborted) return
      closeConnection()
      update({
        status: "failed",
        address,
        error: "The connection to the streamer agent was lost. Try again.",
      })
    }
    const updateConnectionState = () => {
      if (current.signal.aborted) return
      switch (peerConnection.connectionState) {
        case "connected":
          clearTimeout(reconnectTimeout)
          reconnectTimeout = undefined
          update({ status: "connected", address, connection: opened })
          break
        case "disconnected":
          update({ status: "reconnecting", address, connection: opened })
          reconnectTimeout ??= setTimeout(fail, 8000)
          void opened.checkSessionStatus?.()
          break
        case "failed":
        case "closed":
          // Give terminal observation a bounded chance to retain the real reason.
          if (opened.checkSessionStatus) {
            void opened.checkSessionStatus()
            reconnectTimeout ??= setTimeout(fail, 1000)
          } else fail()
          break
        default:
          update({ status: "connecting", address, connection: opened })
      }
    }
    peerConnection.addEventListener("connectionstatechange", updateConnectionState)
    current.signal.addEventListener(
      "abort",
      () => {
        clearTimeout(reconnectTimeout)
        clearTimeout(statusTimer)
        peerConnection.removeEventListener("connectionstatechange", updateConnectionState)
      },
      { once: true },
    )
    const unsubscribeEnded = opened.subscribeSessionEnded?.((ended) => {
      if (current.signal.aborted) return
      closeConnection()
      update({ status: "ended", address, reason: ended.reason })
    })
    if (current.signal.aborted) unsubscribeEnded?.()
    else {
      current.signal.addEventListener("abort", () => unsubscribeEnded?.(), { once: true })
      updateConnectionState()
    }

    async function checkStatus() {
      const available = await opened.isAvailable!(current.signal).catch(() => true)
      if (current.signal.aborted) return
      if (!available) {
        closeConnection()
        update({ status: "ended" })
      } else {
        statusTimer = setTimeout(checkStatus, 1500)
      }
    }
    if (opened.isAvailable && !current.signal.aborted) statusTimer = setTimeout(checkStatus, 1500)
  }

  function disconnect() {
    closeConnection()
    update({ status: "idle" })
  }

  return {
    connect,
    disconnect,
    getSnapshot: () => state,
    subscribe(listener: () => void) {
      if (disposed) return () => {}
      listeners.add(listener)
      return () => {
        listeners.delete(listener)
      }
    },
    dispose() {
      if (disposed) return
      disposed = true
      disconnect()
      listeners.clear()
    },
  }
}

export type StreamClient = ReturnType<typeof createStreamClient>
