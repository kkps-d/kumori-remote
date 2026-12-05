// Starts the remote stream, falling back to muted when the browser blocks audio.

import { parseStreamerAgentAddress } from "./streamer-agent-connection.ts"

type PlayableVideo = Pick<HTMLVideoElement, "muted" | "play">

/**
 * Plays the video. Browsers block unmuted playback until the user has interacted with the page,
 * which would stop the video too, so a blocked play is retried muted.
 * Resolves to true if it had to mute.
 */
export async function playWithMutedFallback(
  video: PlayableVideo,
  isCurrent = () => true,
): Promise<boolean> {
  try {
    await video.play()
    return false
  } catch (error) {
    // Other failures, such as AbortError when the stream is replaced, aren't about audio.
    if (!isCurrent() || video.muted || (error as DOMException).name !== "NotAllowedError")
      return false
    video.muted = true
    await video.play().catch(() => {})
    return true
  }
}

/**
 * Whether the streamer agent runs on this computer. Its audio capture would pick up our playback and
 * send it back, so such sessions start muted.
 */
export function isLocalAgent(address: string): boolean {
  const { hostname } = parseStreamerAgentAddress(address)
  return hostname === "localhost" || hostname === "[::1]" || hostname.startsWith("127.")
}

export interface PlaybackState {
  muted: boolean
  blocked: boolean
}

/** Attaches media without choosing persistence or local-agent policy for the caller. */
export function attachStreamPlayback(
  video: HTMLVideoElement,
  stream: MediaStream,
  { muted = false, onChange }: { muted?: boolean; onChange?: (state: PlaybackState) => void } = {},
) {
  let disposed = false
  let attempt = 0
  let state: PlaybackState = { muted, blocked: false }
  video.srcObject = stream
  video.muted = muted

  async function play() {
    const id = ++attempt
    const isCurrent = () => !disposed && id === attempt
    const blocked = await playWithMutedFallback(video, isCurrent)
    if (!isCurrent()) return
    state = { muted: video.muted, blocked }
    onChange?.(state)
  }

  void play()
  return {
    getSnapshot: () => state,
    setMuted(next: boolean) {
      if (disposed) return
      ++attempt
      video.muted = next
      state = { muted: next, blocked: false }
      onChange?.(state)
      // Call play synchronously within the user's gesture so audio can be unlocked.
      if (!next) void play()
    },
    dispose() {
      if (disposed) return
      disposed = true
      ++attempt
      if (video.srcObject === stream) video.srcObject = null
    },
  }
}
