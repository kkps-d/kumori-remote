import {
  SessionEndedError,
  type ActiveSession,
  type SessionEnded,
  type SessionInfo,
} from "./protocol.ts"

const STATUS_TIMEOUT_MS = 3000
const UPDATE_TIMEOUT_MS = 45000
const reasons = new Set([
  "replaced",
  "userDisconnected",
  "agentShutdown",
  "captureFailed",
  "connectionLost",
])

/** Owns direct-session HTTP/SSE observation independently of queued settings requests. */
export function observeSession(
  sessionUrl: URL,
  onEnded: () => void,
  request: typeof fetch = fetch,
) {
  const lifetime = new AbortController()
  const listeners = new Set<(ended: SessionEnded) => void>()
  let terminal: SessionEnded | undefined
  let pending: Promise<void> | undefined
  const events = new EventSource(`${sessionUrl.href}/events`)

  function stopEvents() {
    events.removeEventListener("sessionEnded", receiveEnded)
    events.onerror = null
    events.close()
  }

  function finish(ended: SessionEnded) {
    if (terminal || lifetime.signal.aborted) return
    terminal = ended
    stopEvents()
    try {
      for (const listener of listeners) listener(ended)
    } finally {
      onEnded()
    }
  }

  async function read(init: RequestInit = {}): Promise<ActiveSession> {
    if (terminal) throw new SessionEndedError(terminal)
    const signal = AbortSignal.any([
      lifetime.signal,
      AbortSignal.timeout(init.method === "PATCH" ? UPDATE_TIMEOUT_MS : STATUS_TIMEOUT_MS),
      ...(init.signal ? [init.signal] : []),
    ])
    const response = await request(sessionUrl, { ...init, signal })
    if (terminal) throw new SessionEndedError(terminal)
    lifetime.signal.throwIfAborted()
    if (response.status === 404) {
      finish({ sessionId: sessionUrl.pathname.split("/").at(-1)!, reason: null })
    } else if (!response.ok) {
      throw new Error(
        (await response.text()) || `The streamer agent responded with ${response.status}.`,
      )
    } else {
      const info = (await response.json()) as SessionInfo
      if (terminal) throw new SessionEndedError(terminal)
      lifetime.signal.throwIfAborted()
      if (info.state === "ended") finish(info)
      else {
        if (terminal) throw new SessionEndedError(terminal)
        lifetime.signal.throwIfAborted()
        return info
      }
    }
    throw new SessionEndedError(terminal!)
  }

  function checkStatus(): Promise<void> {
    if (terminal || lifetime.signal.aborted) return Promise.resolve()
    pending ??= read()
      .then(
        () => {},
        () => {},
      )
      .finally(() => {
        pending = undefined
      })
    return pending
  }

  function receiveEnded(event: Event) {
    try {
      const ended = JSON.parse((event as MessageEvent<string>).data) as SessionEnded
      const id = sessionUrl.pathname.split("/").at(-1)
      if (ended.sessionId === id && ended.reason && reasons.has(ended.reason)) finish(ended)
      else void checkStatus()
    } catch {
      void checkStatus()
    }
  }
  events.addEventListener("sessionEnded", receiveEnded)
  events.onerror = () => {
    void checkStatus()
  }

  return {
    read,
    checkStatus,
    subscribe(listener: (ended: SessionEnded) => void) {
      if (terminal) listener(terminal)
      else if (!lifetime.signal.aborted) listeners.add(listener)
      return () => {
        listeners.delete(listener)
      }
    },
    close() {
      stopEvents()
      lifetime.abort()
      listeners.clear()
    },
  }
}
