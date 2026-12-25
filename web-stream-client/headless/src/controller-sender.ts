import type { InputChannel } from "./input-sender.ts"
import { neutralControllerState, type ControllerState } from "./gamepad.ts"

const pausedChannels = new WeakSet<InputChannel>()

export function setControllerSendersPaused(channel: InputChannel, paused: boolean) {
  if (paused) {
    resetControllerSenders(channel)
    pausedChannels.add(channel)
  } else pausedChannels.delete(channel)
}

const activeSenders = new WeakMap<InputChannel, Set<() => void>>()

/** Used by the channel's keyboard/mouse sender when releasing all input sources. */
export function resetControllerSenders(channel: InputChannel) {
  for (const reset of activeSenders.get(channel) ?? []) reset()
}

function isNeutralState(state: ControllerState): boolean {
  return (
    state.buttons.length === 0 &&
    state.left_stick[0] === 0 &&
    state.left_stick[1] === 0 &&
    state.right_stick[0] === 0 &&
    state.right_stick[1] === 0 &&
    state.left_trigger === 0 &&
    state.right_trigger === 0 &&
    (!state.gyroscope || state.gyroscope.every((axis) => axis === 0))
  )
}

/** A separate rate limiter prevents controller motion from delaying mouse input or button edges. */
export function createControllerSender(channel: InputChannel, rateHz = 125) {
  let current = neutralControllerState()
  let last = neutralControllerState()
  let pending: ReturnType<typeof setTimeout> | undefined
  let lastSent = -Infinity
  let disposed = false
  function send() {
    clearTimeout(pending)
    pending = undefined
    if (channel.readyState !== "open" || pausedChannels.has(channel)) {
      current = neutralControllerState()
      return
    }
    // A reliable channel must never accumulate seconds of obsolete controller motion.
    if ((channel.bufferedAmount ?? 0) > 16384) {
      channel.close?.()
      current = neutralControllerState()
      return
    }
    channel.send(JSON.stringify({ type: "gamepad", state: current }))
    last = structuredClone(current)
    lastSent = performance.now()
  }
  const heartbeat = setInterval(() => {
    if (!isNeutralState(current)) send()
  }, 250)
  function reset() {
    current = neutralControllerState()
    send()
  }
  let senders = activeSenders.get(channel)
  if (!senders) {
    senders = new Set()
    activeSenders.set(channel, senders)
  }
  senders.add(reset)
  return {
    update(state: ControllerState) {
      if (disposed) return
      current = structuredClone(state)
      const edge =
        JSON.stringify(current.buttons) !== JSON.stringify(last.buttons) ||
        (current.left_trigger === 0) !== (last.left_trigger === 0) ||
        (current.right_trigger === 0) !== (last.right_trigger === 0)
      if (edge || performance.now() - lastSent >= 1000 / rateHz) send()
      else if (pending === undefined)
        pending = setTimeout(send, Math.ceil(1000 / rateHz - (performance.now() - lastSent)))
    },
    reset,
    dispose() {
      if (disposed) return
      disposed = true
      senders.delete(reset)
      clearInterval(heartbeat)
      reset()
    },
  }
}
