import type { InputChannel } from "./input-sender.ts"
import { resetControllerSenders, setControllerSendersPaused } from "./controller-sender.ts"
import type { ControllerProfile } from "./gamepad.ts"

let nextRequestId = 0

export interface ControllerProfileSnapshot {
  profile: ControllerProfile | null
  generation: number | null
  available: boolean
  switching: boolean
  error: string | null
}

/** Observes the workload's actual device. Selection is acknowledged over the ordered input channel. */
export function receiveControllerProfile(channel: InputChannel & EventTarget) {
  let state: ControllerProfileSnapshot | null = null
  let disposed = false
  let pending:
    | {
        id: string
        timer: ReturnType<typeof setTimeout>
        resolve: () => void
        reject: (error: Error) => void
      }
    | undefined
  const listeners = new Set<() => void>()
  const publish = (next: ControllerProfileSnapshot) => {
    state = next
    for (const listener of listeners) listener()
  }
  function unavailable(message: string) {
    setControllerSendersPaused(channel, true)
    publish({
      profile: state?.profile ?? null,
      generation: null,
      available: false,
      switching: false,
      error: message,
    })
    if (pending) {
      clearTimeout(pending.timer)
      pending.reject(new Error(message))
      pending = undefined
    }
  }
  function onMessage(event: Event) {
    const data = (event as MessageEvent).data
    if (typeof data !== "string") return
    let message
    try {
      message = JSON.parse(data)
    } catch {
      return
    }
    if (message?.type !== "gamepadProfile" || typeof message.requestId !== "string") return
    if (pending && message.requestId !== pending.id) return
    if (!pending && message.requestId !== "") return
    const profile = message.profile
    const known = profile === "xbox360" || profile === "dualsense"
    if (!known && profile !== null) return
    const validGeneration = Number.isSafeInteger(message.generation) && message.generation >= 1
    if (known && !validGeneration) return
    if (profile === null && message.generation !== null && !validGeneration) return
    if (message.error !== null && typeof message.error !== "string") return
    const nextGeneration = validGeneration ? message.generation : null
    const generationChanged =
      state?.generation !== null &&
      state?.generation !== undefined &&
      nextGeneration !== state.generation
    const request = pending
    pending = undefined
    if (request) clearTimeout(request.timer)
    if (generationChanged) resetControllerSenders(channel)
    setControllerSendersPaused(channel, !known)
    publish({
      profile,
      generation: nextGeneration,
      available: known,
      switching: false,
      error: message.error,
    })
    if (message.error) request?.reject(new Error(message.error))
    else request?.resolve()
  }
  const onClose = () => unavailable("Controller connection was lost. Reconnect the stream.")
  channel.addEventListener("message", onMessage)
  channel.addEventListener("close", onClose)

  function request(profile?: ControllerProfile): Promise<void> {
    if (disposed || channel.readyState !== "open")
      return Promise.reject(new Error("Controller connection is not open"))
    if (pending) return Promise.reject(new Error("A controller request is already in progress"))
    setControllerSendersPaused(channel, true)
    publish({
      profile: state?.profile ?? null,
      generation: state?.generation ?? null,
      available: false,
      switching: true,
      error: null,
    })
    return new Promise((resolve, reject) => {
      const id = String(++nextRequestId)
      pending = {
        id,
        resolve,
        reject,
        timer: setTimeout(
          () =>
            unavailable(
              "Controller switch was not confirmed. Refresh the controller status before trying again.",
            ),
          5000,
        ),
      }
      try {
        channel.send(
          JSON.stringify({
            type: "gamepadProfile",
            requestId: id,
            ...(profile ? { profile } : {}),
          }),
        )
      } catch {
        unavailable("Could not reach the controller. Reconnect the stream.")
      }
    })
  }
  return {
    getSnapshot: () => state,
    subscribe(listener: () => void) {
      listeners.add(listener)
      return () => listeners.delete(listener)
    },
    select: (profile: ControllerProfile) => request(profile),
    refresh: () => request(),
    dispose() {
      if (disposed) return
      disposed = true
      channel.removeEventListener("message", onMessage)
      channel.removeEventListener("close", onClose)
      if (pending) {
        clearTimeout(pending.timer)
        pending.reject(new Error("Controller connection was disposed"))
        pending = undefined
      }
      listeners.clear()
    },
  }
}
export type ControllerProfileClient = ReturnType<typeof receiveControllerProfile>
