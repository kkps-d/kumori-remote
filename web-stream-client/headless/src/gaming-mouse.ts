// Desktop agents omit this message. The first recognized state advertises the pilot.
export type GamingMouseState = "relative" | "absolute" | "unavailable"

export function receiveGamingMouseState(channel: RTCDataChannel) {
  let state: GamingMouseState | null = null
  const listeners = new Set<() => void>()

  function update(next: GamingMouseState) {
    if (state === next) return
    state = next
    for (const listener of listeners) listener()
  }

  const onMessage = (event: MessageEvent) => {
    if (typeof event.data !== "string") return
    try {
      const message = JSON.parse(event.data)
      if (message?.type !== "gamingMouseState") return
      const mode = message.mode
      if (mode === "relative" || mode === "absolute" || mode === "unavailable") update(mode)
    } catch {
      // A malformed control message must not affect input.
    }
  }
  const onClose = () => {
    if (state !== null) update("unavailable")
  }

  channel.addEventListener("message", onMessage)
  channel.addEventListener("close", onClose)

  return {
    dispose() {
      channel.removeEventListener("message", onMessage)
      channel.removeEventListener("close", onClose)
      listeners.clear()
    },
    getSnapshot: () => state,
    subscribe(listener: () => void) {
      listeners.add(listener)
      return () => listeners.delete(listener)
    },
  }
}

export type GamingMouse = ReturnType<typeof receiveGamingMouseState>
