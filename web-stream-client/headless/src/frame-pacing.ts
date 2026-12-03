export const FRAME_PACING_WINDOW_MS = 5000
const MAX_SAMPLES = 1024

type Frame = Pick<VideoFrameCallbackMetadata, "presentationTime" | "presentedFrames">

export interface FrameInterval {
  endedAt: number
  durationMs: number
  startsSegment: boolean
}

export class FramePacingHistory {
  private previous?: Frame
  private startsSegment = true
  private intervals: FrameInterval[] = []

  add(frame: Frame) {
    const previous = this.previous
    this.previous = frame
    if (!previous) return

    const durationMs = frame.presentationTime - previous.presentationTime
    if (durationMs < 0) this.intervals.length = 0
    // A missed callback doesn't reveal the individual intervals between presentations.
    if (durationMs <= 0 || frame.presentedFrames !== previous.presentedFrames + 1) {
      this.startsSegment = true
    } else {
      this.intervals.push({
        endedAt: frame.presentationTime,
        durationMs,
        startsSegment: this.startsSegment,
      })
      this.startsSegment = false
    }
    this.recent(frame.presentationTime)
  }

  recent(now: number): readonly FrameInterval[] {
    const cutoff = now - FRAME_PACING_WINDOW_MS
    let discard = Math.max(0, this.intervals.length - MAX_SAMPLES)
    while (discard < this.intervals.length && this.intervals[discard].endedAt < cutoff) discard++
    if (discard) this.intervals.splice(0, discard)
    return this.intervals
  }
}

export function supportsFramePacing(video: HTMLVideoElement) {
  return (
    typeof video.requestVideoFrameCallback === "function" &&
    typeof video.cancelVideoFrameCallback === "function"
  )
}

/** Observes presentation intervals; drawing and readout formatting belong to the consumer. */
export function observeFramePacing(
  video: HTMLVideoElement,
  {
    onUpdate,
    onSummary,
  }: {
    onUpdate: (samples: readonly FrameInterval[], now: number, peak: number) => void
    onSummary: (latest: number | undefined, peak: number | undefined) => void
  },
) {
  if (!supportsFramePacing(video)) return () => {}
  const page = video.ownerDocument
  let history = new FramePacingHistory()
  let callbackId: number | undefined
  let animationId: number | undefined
  let readoutTimer: ReturnType<typeof setInterval> | undefined
  let nextRedrawAt = 0
  let latestMs: number | undefined
  let peakMs = 0
  let disposed = false
  const onFrame: VideoFrameRequestCallback = (_now, metadata) => {
    if (disposed || page.hidden) return
    history.add(metadata)
    callbackId = video.requestVideoFrameCallback(onFrame)
  }
  const draw = () => {
    const now = performance.now()
    const samples = history.recent(now)
    latestMs = samples.at(-1)?.durationMs
    peakMs = samples.reduce((max, sample) => Math.max(max, sample.durationMs), 0)
    onUpdate(samples, now, peakMs)
  }
  const updateReadouts = () => onSummary(latestMs, peakMs || undefined)
  const redrawIntervalMs = 1000 / 30
  const animate = (now: number) => {
    if (disposed || page.hidden) return
    // Skip missed redraws rather than accumulating work after browser stalls.
    const elapsed = now + 0.5 - nextRedrawAt
    if (elapsed >= 0) {
      nextRedrawAt += (Math.floor(elapsed / redrawIntervalMs) + 1) * redrawIntervalMs
      draw()
    }
    animationId = requestAnimationFrame(animate)
  }
  const stop = () => {
    if (callbackId !== undefined) video.cancelVideoFrameCallback(callbackId)
    callbackId = undefined
    if (animationId !== undefined) cancelAnimationFrame(animationId)
    animationId = undefined
    clearInterval(readoutTimer)
  }
  const onVisibilityChange = () => {
    if (disposed) return
    stop()
    history = new FramePacingHistory()
    draw()
    updateReadouts()
    if (page.hidden) return
    callbackId = video.requestVideoFrameCallback(onFrame)
    nextRedrawAt = performance.now() + redrawIntervalMs
    animationId = requestAnimationFrame(animate)
    readoutTimer = setInterval(updateReadouts, 250)
  }
  onVisibilityChange()
  page.addEventListener("visibilitychange", onVisibilityChange)
  return () => {
    if (disposed) return
    disposed = true
    page.removeEventListener("visibilitychange", onVisibilityChange)
    stop()
  }
}
