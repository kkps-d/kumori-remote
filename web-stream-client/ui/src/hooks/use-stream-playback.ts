import { useEffect, useRef, useState, type RefObject } from "react"
import {
  attachStreamPlayback,
  isLocalAgent,
  type StreamerAgentConnection,
} from "@kumori/web-stream-client"
import { readAudioMuted, saveAudioMuted } from "@/lib/saved-settings"

/** The UI chooses and persists mute preferences; playback handles browser audio restrictions. */
export function useStreamPlayback(
  videoRef: RefObject<HTMLVideoElement | null>,
  address: string,
  connection?: StreamerAgentConnection,
) {
  const [muted, setMuted] = useState(() => readAudioMuted() || isLocalAgent(address))
  const preference = useRef(muted)
  const playback = useRef<ReturnType<typeof attachStreamPlayback> | undefined>(undefined)
  useEffect(() => {
    const video = videoRef.current
    if (!video || !connection) return
    const binding = attachStreamPlayback(video, connection.stream, {
      muted: preference.current,
      onChange: (state) => setMuted(state.muted),
    })
    playback.current = binding
    return () => {
      binding.dispose()
      playback.current = undefined
    }
  }, [videoRef, connection])

  function toggleMuted() {
    const next = !muted
    preference.current = next
    saveAudioMuted(next)
    setMuted(next)
    playback.current?.setMuted(next)
  }
  return { muted, toggleMuted }
}
