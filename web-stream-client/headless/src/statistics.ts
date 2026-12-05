import type { StreamerAgentConnection, EncodingStats } from "./streamer-agent-connection.ts"
import { averageEncodeMs, readStreamStats, type StatsSample } from "./stream-stats.ts"

/** Slow requests never overlap. Stopping also suppresses results already in flight. */
function pollEverySecond(task: (signal: AbortSignal) => Promise<void>) {
  const controller = new AbortController()
  let timeout: ReturnType<typeof setTimeout> | undefined
  const run = async () => {
    try {
      await task(controller.signal)
    } finally {
      if (!controller.signal.aborted) timeout = setTimeout(run, 1000)
    }
  }
  void run()
  return () => {
    controller.abort()
    clearTimeout(timeout)
  }
}

export function observeStreamStats(
  connection: StreamerAgentConnection,
  onSample: (stats: ReturnType<typeof readStreamStats> | undefined) => void,
) {
  let previous: StatsSample | undefined
  return pollEverySecond(async (signal) => {
    let next: ReturnType<typeof readStreamStats> | undefined
    try {
      next = readStreamStats(await connection.peerConnection.getStats(), previous)
    } catch {
      // Missing samples remain unavailable instead of showing stale values.
    }
    if (signal.aborted) return
    previous = next?.sample
    onSample(next)
    if (signal.aborted || !next?.sample.video || !connection.reportTelemetry) return
    const { fps, droppedFrames, rttMs, lossPercent } = next
    await connection
      .reportTelemetry({ fps, droppedFrames, rttMs, lossPercent }, signal)
      .catch(() => {})
  })
}

export function observeEncodingStats(
  connection: StreamerAgentConnection,
  onSample: (encodeMs: number | undefined) => void,
) {
  let previous: EncodingStats | undefined
  return pollEverySecond(async (signal) => {
    let current: EncodingStats | undefined
    try {
      current = await connection.getEncodingStats(
        AbortSignal.any([signal, AbortSignal.timeout(3000)]),
      )
    } catch {
      // Encoding stats are optional and must not interrupt the stream.
    }
    if (signal.aborted) return
    onSample(averageEncodeMs(current, previous))
    previous = current
  })
}
