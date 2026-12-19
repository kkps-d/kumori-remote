import {
  FRAME_PACING_WINDOW_MS,
  observeEncodingStats,
  observeFramePacing,
  observeStreamStats,
  readStreamStats,
  type FrameInterval,
  type Resolution,
  type StreamerAgentConnection,
} from "@kumori/web-stream-client";
import { useEffect, useEffectEvent, useRef, useState, type RefObject } from "react";
import type { StatsMode } from "./saved-settings";
import { advancedStats, basicStats, framePacing, type StatName } from "./stat-definitions";

interface StatsHudProps {
  connection: StreamerAgentConnection;
  videoRef: RefObject<HTMLVideoElement | null>;
  targetFps?: number;
  source?: Resolution;
  mode: StatsMode;
}

export function StatsHud({ connection, videoRef, targetFps, source, mode }: StatsHudProps) {
  const [stats, setStats] = useState<ReturnType<typeof readStreamStats>>();
  const [encodeMs, setEncodeMs] = useState<number>();

  useEffect(() => {
    if (mode === "none") return;
    return observeStreamStats(connection, setStats);
  }, [connection, mode]);

  useEffect(() => {
    if (mode !== "advanced") return;
    const stop = observeEncodingStats(connection, setEncodeMs);
    return () => {
      stop();
      setEncodeMs(undefined);
    };
  }, [connection, mode]);

  if (mode === "none") return null;

  if (mode === "basic") {
    const stream = formatCompactResolution(stats?.width, stats?.height);
    const bitrate = formatBitrate(stats?.bitrateKbps);
    const fps = formatValue(stats?.fps, "fps", 0);
    const rtt = formatValue(stats?.rttMs, "ms");

    return (
      <aside key="basic" className="viewer-stats-basic" aria-label="Basic stream statistics">
        <span>{stream}</span>
        <span className="viewer-stats-dot" aria-hidden="true" />
        <span>{bitrate}</span>
        <span className="viewer-stats-dot" aria-hidden="true" />
        <span>{fps}</span>
        <span className="viewer-stats-dot" aria-hidden="true" />
        <span>{rtt}</span>
      </aside>
    );
  }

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
  };

  return (
    <aside key="advanced" className="viewer-stats-advanced" aria-label="Advanced stream statistics">
      <dl aria-label="Basic statistics" className="viewer-stats-list">
        {basicStats.map(({ name }) => (
          <div key={name} className="viewer-stats-row">
            <dt>{name}</dt>
            <dd className="viewer-stats-strong">{values[name]}</dd>
          </div>
        ))}
      </dl>
      <div className="viewer-stats-divider" />
      <dl aria-label="Advanced statistics" className="viewer-stats-list">
        {advancedStats.map(({ name }) => (
          <div key={name} className="viewer-stats-row">
            <dt>{name}</dt>
            <dd>{values[name]}</dd>
          </div>
        ))}
      </dl>
      <FramePacingGraph connection={connection} videoRef={videoRef} targetFps={targetFps} />
    </aside>
  );
}

function FramePacingGraph({
  connection,
  videoRef,
  targetFps,
}: {
  connection: StreamerAgentConnection;
  videoRef: RefObject<HTMLVideoElement | null>;
  targetFps?: number;
}) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const scaleLabelRef = useRef<HTMLSpanElement>(null);
  const [latest, setLatest] = useState<number>();
  const [peak, setPeak] = useState<number>();
  const targetMs = targetFps !== undefined && targetFps > 0 ? 1000 / targetFps : undefined;
  const supported =
    typeof HTMLVideoElement.prototype.requestVideoFrameCallback === "function" &&
    typeof HTMLVideoElement.prototype.cancelVideoFrameCallback === "function";

  const redraw = useEffectEvent(
    (samples: readonly FrameInterval[], now: number, currentPeak: number) => {
      const maxMs = Math.max(currentPeak, targetMs === undefined ? 33.3 : 2 * targetMs);
      const canvas = canvasRef.current;
      if (canvas) drawGraph(canvas, samples, now, maxMs, targetMs);

      const scaleLabel = scaleLabelRef.current;
      const scaleText = `0–${formatMs(maxMs)}`;
      if (scaleLabel && scaleLabel.textContent !== scaleText) scaleLabel.textContent = scaleText;
    },
  );

  useEffect(() => {
    const video = videoRef.current;
    if (!video || !supported) return;

    return observeFramePacing(video, {
      onUpdate: redraw,
      onSummary(nextLatest, nextPeak) {
        setLatest(nextLatest);
        setPeak(nextPeak);
      },
    });
  }, [connection, supported, videoRef]);

  return (
    <section aria-label={framePacing.name} className="viewer-pacing">
      <div className="viewer-pacing-head">
        <span>{framePacing.name} (5 s)</span>
        {supported && targetMs !== undefined && (
          <span className="viewer-pacing-target">{formatMs(targetMs)} target</span>
        )}
      </div>
      {supported ? (
        <>
          <canvas ref={canvasRef} aria-hidden="true" className="viewer-pacing-canvas" />
          <div aria-hidden="true" className="viewer-pacing-axis">
            <span>5 s</span>
            <span ref={scaleLabelRef} />
            <span>Now</span>
          </div>
          <dl aria-label="Frame interval summary" className="viewer-pacing-summary">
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
        <p className="viewer-pacing-unavailable">Unavailable in this browser</p>
      )}
    </section>
  );
}

function drawGraph(
  canvas: HTMLCanvasElement,
  samples: readonly FrameInterval[],
  now: number,
  maxMs: number,
  targetMs?: number,
) {
  const width = canvas.clientWidth;
  const height = canvas.clientHeight;
  const ctx = canvas.getContext("2d");
  if (!ctx || width < 2 || height < 2) return;

  const pixelWidth = Math.round(width * window.devicePixelRatio);
  const pixelHeight = Math.round(height * window.devicePixelRatio);
  if (canvas.width !== pixelWidth) canvas.width = pixelWidth;
  if (canvas.height !== pixelHeight) canvas.height = pixelHeight;
  ctx.setTransform(pixelWidth / width, 0, 0, pixelHeight / height, 0, 0);
  ctx.clearRect(0, 0, width, height);

  const y = (ms: number) => height - 1 - (ms / maxMs) * (height - 2);
  if (targetMs !== undefined) {
    ctx.strokeStyle = "rgba(255, 255, 255, 0.24)";
    ctx.setLineDash([3, 3]);
    ctx.beginPath();
    ctx.moveTo(0, y(targetMs));
    ctx.lineTo(width, y(targetMs));
    ctx.stroke();
    ctx.setLineDash([]);
  }

  ctx.strokeStyle = "#a3ceda";
  ctx.fillStyle = "#a3ceda";
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  for (const [index, { endedAt, durationMs, startsSegment }] of samples.entries()) {
    const x = 1 + (1 - (now - endedAt) / FRAME_PACING_WINDOW_MS) * (width - 2);
    const pointY = y(durationMs);
    if (!index || startsSegment) {
      ctx.fillRect(x - 0.75, pointY - 0.75, 1.5, 1.5);
      ctx.moveTo(x, pointY);
    } else {
      ctx.lineTo(x, pointY);
    }
  }
  ctx.stroke();
}

function formatMs(value?: number) {
  return value === undefined ? "—" : `${value.toFixed(1)} ms`;
}

function formatValue(number: number | undefined, unit: string, decimals = 1) {
  return number === undefined || !Number.isFinite(number)
    ? "—"
    : `${number.toFixed(decimals)} ${unit}`;
}

function formatResolution(width?: number, height?: number) {
  return width && height ? `${width}×${height} px` : "—";
}

function formatCompactResolution(width?: number, height?: number) {
  return width && height ? `${width}×${height}` : "—";
}

function formatBitrate(bitrateKbps?: number) {
  if (bitrateKbps === undefined) return "—";
  if (bitrateKbps >= 1000) return formatValue(bitrateKbps / 1000, "Mbps");
  return formatValue(bitrateKbps, "kbps", 0);
}
