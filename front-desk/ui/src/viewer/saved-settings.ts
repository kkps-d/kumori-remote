import {
  scaleToHeight,
  type MouseMode,
  type StreamInfo,
  type StreamSettings,
  type TouchMode,
} from "@kumori/web-stream-client";

const INPUT_SETTINGS_KEY = "inputSettings";
const STREAM_SETTINGS_KEY = "kumori.viewerStreamSettings";
const AUDIO_MUTED_KEY = "audioMuted";
const AUDIO_SETTINGS_KEY = "kumori.viewerAudio";
const STATS_MODE_KEY = "kumori.viewerStatsMode";

export const INPUT_RATES_HZ = [125, 250, 500, 1000] as const;

export interface InputSettings {
  mouse: MouseMode;
  touch: TouchMode;
  rateHz: number;
}

export interface SavedStreamSettings {
  height: number | null;
  framerate: number;
  bitrateKbps: number;
  encoder?: string;
}

export interface AudioSettings {
  volume: number;
  muted: boolean;
}

export type StatsMode = "none" | "basic" | "advanced";

const MOUSE_MODES: readonly MouseMode[] = ["gaming", "absolute", "relative"];
const TOUCH_MODES: readonly TouchMode[] = ["touchscreen", "direct", "trackpad"];

function readStorage(key: string): string | null {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}

function writeStorage(key: string, value: string): void {
  try {
    localStorage.setItem(key, value);
  } catch {
    // Storage may be unavailable in private browsing or restricted embeds.
  }
}

export function readInputSettings(): InputSettings {
  try {
    const saved = JSON.parse(readStorage(INPUT_SETTINGS_KEY) ?? "null");
    const mouse = saved?.mouse ?? saved?.mode;
    if (MOUSE_MODES.includes(mouse) && INPUT_RATES_HZ.includes(saved?.rateHz)) {
      return {
        mouse,
        touch: TOUCH_MODES.includes(saved.touch) ? saved.touch : "touchscreen",
        rateHz: saved.rateHz,
      };
    }
  } catch {
    // Fall back to defaults on malformed storage.
  }
  return { mouse: "gaming", touch: "touchscreen", rateHz: 125 };
}

export function saveInputSettings(settings: InputSettings): void {
  writeStorage(INPUT_SETTINGS_KEY, JSON.stringify(settings));
}

export function readStreamSettings(): SavedStreamSettings | undefined {
  try {
    const saved = JSON.parse(readStorage(STREAM_SETTINGS_KEY) ?? "null");
    if (
      (saved?.height === null || Number.isInteger(saved?.height)) &&
      Number.isInteger(saved?.framerate) &&
      Number.isInteger(saved?.bitrateKbps) &&
      (saved?.encoder === undefined || typeof saved.encoder === "string")
    ) {
      return saved;
    }
  } catch {
    // Fall back to streamer defaults on malformed storage.
  }
  return undefined;
}

export function saveStreamSettings(
  { settings, limits }: StreamInfo,
  fixedResolution = false,
): void {
  const saved: SavedStreamSettings = {
    height:
      !fixedResolution && settings.height === limits.resolution.height ? null : settings.height,
    framerate: settings.framerate,
    bitrateKbps: settings.bitrateKbps,
    encoder: settings.encoder,
  };
  writeStorage(STREAM_SETTINGS_KEY, JSON.stringify(saved));
}

export function resolveSavedStreamSettings(
  saved: SavedStreamSettings,
  { source, encoders, limits }: StreamInfo,
): Partial<StreamSettings> {
  const largest = limits.resolution;
  const size =
    saved.height === null || saved.height >= largest.height
      ? largest
      : scaleToHeight(source, saved.height);
  const encoderAvailable = encoders.some(
    (encoder) => encoder.id === saved.encoder && encoder.available === true,
  );
  return {
    ...size,
    framerate: Math.min(saved.framerate, limits.framerate),
    bitrateKbps: Math.min(saved.bitrateKbps, limits.bitrateKbps),
    ...(encoderAvailable ? { encoder: saved.encoder } : {}),
  };
}

export function readAudioSettings(): AudioSettings {
  const raw = readStorage(AUDIO_SETTINGS_KEY);
  if (raw !== null) {
    try {
      const saved = JSON.parse(raw);
      const volume =
        typeof saved?.volume === "number" && Number.isFinite(saved.volume)
          ? Math.min(1, Math.max(0, saved.volume))
          : 1;
      const muted = typeof saved?.muted === "boolean" ? saved.muted : false;
      return { volume, muted };
    } catch {
      // Fall back to defaults on malformed storage.
    }
  }
  const legacyMuted = readStorage(AUDIO_MUTED_KEY);
  if (legacyMuted === "true") return { volume: 1, muted: true };
  return { volume: 1, muted: false };
}

export function saveAudioSettings(settings: AudioSettings): void {
  writeStorage(
    AUDIO_SETTINGS_KEY,
    JSON.stringify({
      volume: Math.min(1, Math.max(0, settings.volume)),
      muted: settings.muted,
    }),
  );
}

export function readStatsMode(): StatsMode {
  const raw = readStorage(STATS_MODE_KEY);
  if (raw === "none" || raw === "basic" || raw === "advanced") return raw;
  return "none";
}

export function saveStatsMode(mode: StatsMode): void {
  writeStorage(STATS_MODE_KEY, mode);
}
