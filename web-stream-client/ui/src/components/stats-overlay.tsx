import { useEffect, useState, type RefObject } from "react"

import { FramePacingGraph } from "@/components/frame-pacing-graph"
import type { StreamerAgentConnection, Resolution } from "@kumori/web-stream-client"
import {
  advancedStats,
  basicStats,
  type StatDefinition,
  type StatName,
} from "@/lib/stat-definitions"
import {
  observeStreamStats,
  observeEncodingStats,
  readStreamStats,
} from "@kumori/web-stream-client"

interface StatsOverlayProps {
  connection: StreamerAgentConnection
  videoRef: RefObject<HTMLVideoElement | null>
  targetFps?: number
  source?: Resolution
  basic: boolean
  advanced: boolean
}

export function StatsOverlay({
  connection,
  videoRef,
  targetFps,
  source,
  basic,
  advanced,
}: StatsOverlayProps) {
  const [stats, setStats] = useState<ReturnType<typeof readStreamStats>>()
  const [encodeMs, setEncodeMs] = useState<number>()

  useEffect(() => observeStreamStats(connection, setStats), [connection])
  useEffect(() => {
    if (!advanced) return
    const stop = observeEncodingStats(connection, setEncodeMs)
    return () => {
      stop()
      setEncodeMs(undefined)
    }
  }, [connection, advanced])

  if (!basic && !advanced) return null

  const values: Record<StatName, string> = {
    Stream: formatResolution(stats?.width, stats?.height),
    Bitrate: formatBitrate(stats?.bitrateKbps),
    Framerate: formatValue(stats?.fps, "fps", 0),
    "Net. RTT": formatValue(stats?.rttMs, "ms"),
    Source: formatResolution(source?.width, source?.height),
    "Encode time": formatValue(encodeMs, "ms/frame"),
    "Decode time": formatValue(stats?.decodeMs, "ms/frame"),
    "Packet loss": formatValue(stats?.lossPercent, "%"),
    Jitter: formatValue(stats?.jitterMs, "ms"),
    "Jitter buffer delay": formatValue(stats?.bufferMs, "ms"),
    "Dropped frames": formatValue(stats?.droppedFrames, "frames", 0),
    Freezes:
      stats?.freezeCount === undefined
        ? "—"
        : `${formatValue(stats.freezeCount, "freezes", 0)} / ${formatValue(stats.freezeSeconds, "s")}`,
    Codec: stats?.codec ?? "—",
    // Chromium only exposes the decoder name while the page captures a camera or mic.
    Decoder: stats?.decoder ?? (stats?.sample.video ? "Hidden by browser" : "—"),
  }

  return (
    // Ignores the pointer so clicks and scrolls reach the remote desktop beneath.
    <div className="stream-stats pointer-events-none absolute top-2 left-2 grid max-h-[calc(100%-1rem)] max-w-[calc(100%-1rem)] gap-2 overflow-hidden rounded-md bg-black/60 px-2 py-1.5 font-mono text-[0.6875rem] leading-snug text-white [@media(max-height:380px)_and_(min-width:480px)]:grid-flow-col">
      <div className="min-w-0">
        {basic && <StatsSection title="Basic" stats={basicStats} values={values} />}
        {basic && advanced && <div className="my-1.5 border-t border-white/15" />}
        {advanced && <StatsSection title="Advanced" stats={advancedStats} values={values} />}
      </div>
      {advanced && (
        <FramePacingGraph connection={connection} videoRef={videoRef} targetFps={targetFps} />
      )}
    </div>
  )
}

interface StatsSectionProps {
  title: string
  stats: readonly StatDefinition[]
  values: Record<StatName, string>
}

function StatsSection({ title, stats, values }: StatsSectionProps) {
  return (
    <dl aria-label={`${title} statistics`} className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-2">
      {stats.map(({ name }) => (
        <div key={name} className="contents">
          <dt className="text-white/70">{name}</dt>
          <dd className="break-words text-right tabular-nums">{values[name]}</dd>
        </div>
      ))}
    </dl>
  )
}

function formatValue(number: number | undefined, unit: string, decimals = 1) {
  return number === undefined || !Number.isFinite(number)
    ? "—"
    : `${number.toFixed(decimals)} ${unit}`
}

function formatResolution(width?: number, height?: number) {
  return width && height ? `${width}×${height} px` : "—"
}

function formatBitrate(bitrateKbps?: number) {
  if (bitrateKbps === undefined) return "—"
  if (bitrateKbps >= 1000) return formatValue(bitrateKbps / 1000, "Mbps")
  return formatValue(bitrateKbps, "kbps", 0)
}
