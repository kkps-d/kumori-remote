import type { StreamerAgentConnection } from "./streamer-agent-connection.ts"
import { createInputSender, type InputSender } from "./input-sender.ts"
import { attachKeyboardInput } from "./keyboard-input.ts"
import { attachPointerInput, type MouseMode, type TouchMode } from "./pointer-input.ts"

export interface RemoteInputOptions {
  connection: StreamerAgentConnection
  stage: HTMLElement
  video: HTMLVideoElement
  mouse: MouseMode
  touch: TouchMode
  rateHz?: number
  sender?: InputSender
  onLeaveKeyboard: () => void
  sendEscapeOnPointerRelease?: boolean
  onPointerLockChange?: (locked: boolean, automatic?: boolean) => void
}

/** Binds native listeners without rendering. Dispose before binding a new surface or mode. */
export function attachRemoteInput({
  connection,
  stage,
  video,
  mouse,
  touch,
  rateHz,
  sender = createInputSender(connection.input),
  onLeaveKeyboard,
  sendEscapeOnPointerRelease,
  onPointerLockChange,
}: RemoteInputOptions) {
  let pointerLocked = false
  let explicitLeave = false
  let escapeForwarded = false
  let trackpadActive = false
  let disposed = false
  const gaming = mouse === "gaming"
  const browserHandlesEscape = sendEscapeOnPointerRelease || gaming
  if (rateHz !== undefined) sender.setRate(rateHz)
  const detachKeyboard = attachKeyboardInput(
    stage,
    sender,
    onLeaveKeyboard,
    browserHandlesEscape ? () => pointerLocked : undefined,
    gaming
      ? () => {
          explicitLeave = true
        }
      : undefined,
    (held) => {
      escapeForwarded = held
    },
  )
  const sendCursor = () =>
    sender.setStreamCursor(gaming ? trackpadActive : mouse === "relative" || touch === "trackpad")
  sendCursor()
  connection.input.addEventListener("open", sendCursor)
  const detachPointer = attachPointerInput(
    video,
    sender,
    mouse,
    touch,
    {
      sendEscapeOnRelease: browserHandlesEscape,
      onChange(locked, automatic) {
        pointerLocked = locked
        explicitLeave = false
        if (!locked) escapeForwarded = false
        onPointerLockChange?.(locked, automatic)
      },
    },
    gaming
      ? {
          state: connection.gamingMouse,
          canRelock: () => document.hasFocus() && document.activeElement === stage,
          hasUserActivation: () => navigator.userActivation?.isActive === true,
          onTrackpad(active) {
            trackpadActive = active
            sendCursor()
          },
          shouldSendEscape: () =>
            !explicitLeave && !escapeForwarded && document.hasFocus() && !document.hidden,
        }
      : undefined,
  )

  return {
    sender,
    dispose() {
      if (disposed) return
      disposed = true
      connection.input.removeEventListener("open", sendCursor)
      detachKeyboard()
      detachPointer()
      explicitLeave = false
      if (pointerLocked) {
        pointerLocked = false
        onPointerLockChange?.(false)
      }
      sender.releaseAll()
      sender.cancelPending()
    },
  }
}
