import { scaleToHeight, type StreamInfo, type StreamSettings } from "@kumori/web-stream-client"

export const QUALITY_LEVELS = [
  { label: "Low", height: 480, bitrateKbps: 6000 },
  { label: "Medium", height: 720, bitrateKbps: 10000 },
  { label: "High", height: 1080, bitrateKbps: 15000 },
] as const

export function qualityOptions(info: StreamInfo) {
  return QUALITY_LEVELS.map((level) => {
    const resolution = scaleToHeight(info.source, level.height)
    return {
      ...level,
      resolution,
      available:
        resolution.width <= info.limits.resolution.width &&
        resolution.height <= info.limits.resolution.height,
    }
  })
}

export function resolveSimpleStreamSettings(
  info: StreamInfo,
  preferredHeight?: number | null,
): Partial<StreamSettings> {
  const available = qualityOptions(info).filter((option) => option.available)
  const preferred = available.filter((option) => option.height <= (preferredHeight ?? Infinity))
  const quality = preferred.at(-1) ?? available[0]
  // The agent lists encoders in priority order, with its best available encoder first.
  const encoder = info.encoders.find((option) => option.available === true)?.id
  return {
    ...quality?.resolution,
    ...(quality ? { bitrateKbps: Math.min(quality.bitrateKbps, info.limits.bitrateKbps) } : {}),
    ...(encoder ? { encoder } : {}),
  }
}
