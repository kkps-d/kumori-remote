import { Popover, PopoverTrigger, PopoverContent } from "@kumori/ui"
import {
  FRAME_PACING_WINDOW_MS,
  observeEncodingStats,
  observeFramePacing,
  observeStreamStats,
  readStreamStats,
  type FrameInterval,
  type Resolution,
  type StreamerAgentConnection,
} from "@kumori/web-stream-client"
import { useEffect, useEffectEvent, useRef, useState, type RefObject } from "react"
import type { StatsMode } from "./saved-settings"
import { advancedStats, basicStats, framePacing, type StatName } from "./stat-definitions"

interface StatsHudProps {
  connection: StreamerAgentConnection
  videoRef: RefObject<HTMLVideoElement | null>
  targetFps?: number
  source?: Resolution
  mode: StatsMode
}

export function StatsHud({ connection, videoRef, targetFps, source, mode }: StatsHudProps) {
  const [stats, setStats] = useState<ReturnType<typeof readStreamStats>>()
  const [encodeMs, setEncodeMs] = useState<number>()

  useEffect(() => {
    if (mode === "none") return
    return observeStreamStats(connection, setStats)
  }, [connection, mode])

  useEffect(() => {
    if (mode !== "advanced") return
    const stop = observeEncodingStats(connection, setEncodeMs)
    return () => {
      stop()
      setEncodeMs(undefined)
    }
  }, [connection, mode])

  const [mobile, setMobile] = useState(false)
  useEffect(() => {
    const query = matchMedia("(any-pointer: coarse) and (max-width: 1100px)")
    const update = () => setMobile(query.matches)
    update()
    query.addEventListener("change", update)
    return () => query.removeEventListener("change", update)
  }, [])
  if (mode === "none") return null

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
  }

  if (mobile)
    return (
      <aside className="viewer-mobile-stats" aria-label="Stream statistics">
        {(mode === "advanced" ? [...basicStats, ...advancedStats] : basicStats).map(
          ({ name, help }) => (
            <Popover key={name}>
              <PopoverTrigger
                render={<button type="button" aria-label={`${name}: ${values[name]}`} />}
              >
                {values[name]}
              </PopoverTrigger>
              <PopoverContent className="viewer-glass viewer-stat-help">
                <strong>{name}</strong>
                <p>{help}</p>
              </PopoverContent>
            </Popover>
          ),
        )}
      </aside>
    )
  if (mode === "basic") {
    const stream = formatCompactResolution(stats?.width, stats?.height)
    const bitrate = formatBitrate(stats?.bitrateKbps)
    const fps = formatValue(stats?.fps, "fps", 0)
    const rtt = formatValue(stats?.rttMs, "ms")

    return (
      <aside
        key="basic"
        className="viewer-glass viewer-stats-basic absolute top-2.5 left-2.5 z-[15] inline-flex items-center gap-[7px] h-5.5 p-[0_8px] rounded-[7px] [box-shadow:0_0_0_1px_rgb(255_255_255_/_9%)] [color:rgb(245_248_250_/_92%)] [font-family:ui-monospace,_'JetBrains_Mono',_Menlo,_monospace] text-[0.64rem] font-semibold tabular-nums pointer-events-none [animation:viewer-hud-enter_var(--duration-normal)_var(--ease-out)]"
        aria-label="Basic stream statistics"
      >
        <span>{stream}</span>
        <span
          className="viewer-stats-dot w-[2.5px] h-[2.5px] rounded-[50%] [background:rgb(255_255_255_/_32%)]"
          aria-hidden="true"
        />
        <span>{bitrate}</span>
        <span
          className="viewer-stats-dot w-[2.5px] h-[2.5px] rounded-[50%] [background:rgb(255_255_255_/_32%)]"
          aria-hidden="true"
        />
        <span>{fps}</span>
        <span
          className="viewer-stats-dot w-[2.5px] h-[2.5px] rounded-[50%] [background:rgb(255_255_255_/_32%)]"
          aria-hidden="true"
        />
        <span>{rtt}</span>
      </aside>
    )
  }

  return (
    <aside
      key="advanced"
      className="viewer-glass viewer-stats-advanced absolute top-3 left-3 z-[15] w-67 max-w-[calc(100%_-_24px)] max-h-[calc(100%_-_24px)] overflow-hidden p-[9px_11px_10px] rounded-[12px] [box-shadow:0_0_0_1px_rgb(255_255_255_/_10%)] [color:#eef3f6] tabular-nums pointer-events-none [animation:viewer-hud-enter_var(--duration-normal)_var(--ease-out)]"
      aria-label="Advanced stream statistics"
    >
      <dl
        aria-label="Basic statistics"
        className="viewer-stats-list grid grid-cols-[auto_minmax(0,_1fr)] gap-[2px_10px] m-0 [font-family:ui-monospace,_'JetBrains_Mono',_Menlo,_monospace] text-[0.64rem] leading-[1.36] [&_dt]:[color:rgb(220_230_235_/_72%)] [&_dd]:m-0 [&_dd]:text-right [&_dd]:[color:#f2f6f8] [&_dd]:[word-break:break-word]"
      >
        {basicStats.map(({ name }) => (
          <div key={name} className="viewer-stats-row contents">
            <dt>{name}</dt>
            <dd className="viewer-stats-strong [color:#fff]! font-semibold">{values[name]}</dd>
          </div>
        ))}
      </dl>
      <div className="viewer-stats-divider h-[1px] [background:rgb(255_255_255_/_11%)] m-[6px_0]" />
      <dl
        aria-label="Advanced statistics"
        className="viewer-stats-list grid grid-cols-[auto_minmax(0,_1fr)] gap-[2px_10px] m-0 [font-family:ui-monospace,_'JetBrains_Mono',_Menlo,_monospace] text-[0.64rem] leading-[1.36] [&_dt]:[color:rgb(220_230_235_/_72%)] [&_dd]:m-0 [&_dd]:text-right [&_dd]:[color:#f2f6f8] [&_dd]:[word-break:break-word]"
      >
        {advancedStats.map(({ name }) => (
          <div key={name} className="viewer-stats-row contents">
            <dt>{name}</dt>
            <dd>{values[name]}</dd>
          </div>
        ))}
      </dl>
      <FramePacingGraph connection={connection} videoRef={videoRef} targetFps={targetFps} />
    </aside>
  )
}

function FramePacingGraph({
  connection,
  videoRef,
  targetFps,
}: {
  connection: StreamerAgentConnection
  videoRef: RefObject<HTMLVideoElement | null>
  targetFps?: number
}) {
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const scaleLabelRef = useRef<HTMLSpanElement>(null)
  const [latest, setLatest] = useState<number>()
  const [peak, setPeak] = useState<number>()
  const targetMs = targetFps !== undefined && targetFps > 0 ? 1000 / targetFps : undefined
  const supported =
    typeof HTMLVideoElement.prototype.requestVideoFrameCallback === "function" &&
    typeof HTMLVideoElement.prototype.cancelVideoFrameCallback === "function"

  const redraw = useEffectEvent(
    (samples: readonly FrameInterval[], now: number, currentPeak: number) => {
      const maxMs = Math.max(currentPeak, targetMs === undefined ? 33.3 : 2 * targetMs)
      const canvas = canvasRef.current
      if (canvas) drawGraph(canvas, samples, now, maxMs, targetMs)

      const scaleLabel = scaleLabelRef.current
      const scaleText = `0–${formatMs(maxMs)}`
      if (scaleLabel && scaleLabel.textContent !== scaleText) scaleLabel.textContent = scaleText
    },
  )

  useEffect(() => {
    const video = videoRef.current
    if (!video || !supported) return

    return observeFramePacing(video, {
      onUpdate: redraw,
      onSummary(nextLatest, nextPeak) {
        setLatest(nextLatest)
        setPeak(nextPeak)
      },
    })
  }, [connection, supported, videoRef])

  return (
    <section
      aria-label={framePacing.name}
      className="viewer-pacing mt-[7px] pt-1.5 [border-top:1px_solid_rgb(255_255_255_/_11%)] [font-family:ui-monospace,_'JetBrains_Mono',_Menlo,_monospace]"
    >
      <div className="viewer-pacing-head flex justify-between gap-1.5 text-[0.59rem] [color:rgb(220_230_235_/_72%)] mb-1">
        <span>{framePacing.name} (5 s)</span>
        {supported && targetMs !== undefined && (
          <span className="viewer-pacing-target [color:#a3ceda]">{formatMs(targetMs)} target</span>
        )}
      </div>
      {supported ? (
        <>
          <canvas
            ref={canvasRef}
            aria-hidden="true"
            className="viewer-pacing-canvas block w-full h-8 rounded-[5px] [background:rgb(255_255_255_/_4%)]"
          />
          <div
            aria-hidden="true"
            className="viewer-pacing-axis flex justify-between gap-1 mt-0.5 text-[0.56rem] [color:rgb(220_230_235_/_58%)]"
          >
            <span>5 s</span>
            <span ref={scaleLabelRef} />
            <span>Now</span>
          </div>
          <dl
            aria-label="Frame interval summary"
            className="viewer-pacing-summary flex justify-between gap-2 m-[3px_0_0] text-[0.6rem] [&_div]:flex [&_div]:gap-[5px] [&_dt]:[color:rgb(220_230_235_/_66%)] [&_dd]:m-0 [&_dd]:[color:#eef3f6]"
          >
            <div>
              <dt>Latest</dt>
              <dd>{formatMs(latest)}</dd>
            </div>
            <div>
              <dt>Peak</dt>
              <dd>{formatMs(peak)}</dd>
            </div>
          </dl>
        </>
      ) : (
        <p className="viewer-pacing-unavailable m-[4px_0_0] text-[0.6rem] [color:rgb(220_230_235_/_66%)]">
          Unavailable in this browser
        </p>
      )}
    </section>
  )
}

function drawGraph(
  canvas: HTMLCanvasElement,
  samples: readonly FrameInterval[],
  now: number,
  maxMs: number,
  targetMs?: number,
) {
  const width = canvas.clientWidth
  const height = canvas.clientHeight
  const ctx = canvas.getContext("2d")
  if (!ctx || width < 2 || height < 2) return

  const pixelWidth = Math.round(width * window.devicePixelRatio)
  const pixelHeight = Math.round(height * window.devicePixelRatio)
  if (canvas.width !== pixelWidth) canvas.width = pixelWidth
  if (canvas.height !== pixelHeight) canvas.height = pixelHeight
  ctx.setTransform(pixelWidth / width, 0, 0, pixelHeight / height, 0, 0)
  ctx.clearRect(0, 0, width, height)

  const y = (ms: number) => height - 1 - (ms / maxMs) * (height - 2)
  if (targetMs !== undefined) {
    ctx.strokeStyle = "rgba(255, 255, 255, 0.24)"
    ctx.setLineDash([3, 3])
    ctx.beginPath()
    ctx.moveTo(0, y(targetMs))
    ctx.lineTo(width, y(targetMs))
    ctx.stroke()
    ctx.setLineDash([])
  }

  ctx.strokeStyle = "#a3ceda"
  ctx.fillStyle = "#a3ceda"
  ctx.lineWidth = 1.5
  ctx.beginPath()
  for (const [index, { endedAt, durationMs, startsSegment }] of samples.entries()) {
    const x = 1 + (1 - (now - endedAt) / FRAME_PACING_WINDOW_MS) * (width - 2)
    const pointY = y(durationMs)
    if (!index || startsSegment) {
      ctx.fillRect(x - 0.75, pointY - 0.75, 1.5, 1.5)
      ctx.moveTo(x, pointY)
    } else {
      ctx.lineTo(x, pointY)
    }
  }
  ctx.stroke()
}

function formatMs(value?: number) {
  return value === undefined ? "—" : `${value.toFixed(1)} ms`
}

function formatValue(number: number | undefined, unit: string, decimals = 1) {
  return number === undefined || !Number.isFinite(number)
    ? "—"
    : `${number.toFixed(decimals)} ${unit}`
}

function formatResolution(width?: number, height?: number) {
  return width && height ? `${width}×${height} px` : "—"
}

function formatCompactResolution(width?: number, height?: number) {
  return width && height ? `${width}×${height}` : "—"
}

function formatBitrate(bitrateKbps?: number) {
  if (bitrateKbps === undefined) return "—"
  if (bitrateKbps >= 1000) return formatValue(bitrateKbps / 1000, "Mbps")
  return formatValue(bitrateKbps, "kbps", 0)
}
