import { useEffect, useMemo, useState, useSyncExternalStore, type RefObject } from "react"

import {
  createInputSender,
  attachRemoteInput,
  type StreamerAgentConnection,
  type MouseMode,
} from "@kumori/web-stream-client"
import { readInputSettings, saveInputSettings, type InputSettings } from "@/lib/saved-settings"

interface RemoteInputOptions extends Omit<InputSettings, "mouse"> {
  mouse: MouseMode
  connection?: StreamerAgentConnection
  stageRef: RefObject<HTMLElement | null>
  videoRef: RefObject<HTMLVideoElement | null>
  /** Moves focus out of the stage when the user presses the leave shortcut; keep it stable. */
  onLeaveKeyboard: () => void
  sendEscapeOnPointerRelease?: boolean
  onPointerLockChange?: (locked: boolean, automatic?: boolean) => void
}

/**
 * Forwards mouse input on the video and keyboard input on the stage to the connection's input
 * channel. Returns the sender, for toolbar shortcuts.
 */
export function useRemoteInput({
  connection,
  stageRef,
  videoRef,
  rateHz,
  ...options
}: RemoteInputOptions) {
  const sender = useMemo(() => connection && createInputSender(connection.input), [connection])
  const { mouse, touch, onLeaveKeyboard, sendEscapeOnPointerRelease, onPointerLockChange } = options
  useEffect(() => {
    sender?.setRate(rateHz)
  }, [sender, rateHz])
  useEffect(() => {
    const stage = stageRef.current
    const video = videoRef.current
    if (!connection || !sender || !stage || !video) return
    const binding = attachRemoteInput({
      connection,
      sender,
      stage,
      video,
      mouse,
      touch,
      onLeaveKeyboard,
      sendEscapeOnPointerRelease,
      onPointerLockChange,
    })
    return binding.dispose
  }, [
    connection,
    sender,
    stageRef,
    videoRef,
    mouse,
    touch,
    onLeaveKeyboard,
    sendEscapeOnPointerRelease,
    onPointerLockChange,
  ])
  return sender
}

/** Mouse mode, touch mode and send rate, remembered across visits. Defaults to absolute, touchscreen, 125 Hz. */
export function useInputSettings() {
  const [settings, setSettings] = useState(readInputSettings)

  useEffect(() => {
    saveInputSettings(settings)
  }, [settings])

  return [settings, setSettings] as const
}

const noGamingState = () => null
const noGamingSubscription = () => () => {}

export function useGamingMouse(
  connection: StreamerAgentConnection | undefined,
  manualMouse: InputSettings["mouse"],
  onManualChange?: (mouse: InputSettings["mouse"]) => void,
) {
  const state = useSyncExternalStore(
    connection?.gamingMouse.subscribe ?? noGamingSubscription,
    connection?.gamingMouse.getSnapshot ?? noGamingState,
  )
  const [selected, setSelected] = useState(false)
  const available = state === "relative" || state === "absolute"
  let mouse: MouseMode = manualMouse
  if (selected) mouse = available ? "gaming" : "relative"

  return {
    mouse,
    available,
    absolute: mouse === "gaming" && state === "absolute",
    lost: selected && state === "unavailable",
    select(mouse: MouseMode) {
      if (mouse === "gaming") {
        if (available) setSelected(true)
      } else {
        setSelected(false)
        onManualChange?.(mouse)
      }
    },
  }
}
