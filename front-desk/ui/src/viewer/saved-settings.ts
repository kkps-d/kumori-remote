import type { MouseMode, TouchMode } from "@kumori/web-stream-client";

const INPUT_SETTINGS_KEY = "inputSettings";
const AUDIO_MUTED_KEY = "audioMuted";
const STATS_MODE_KEY = "kumori.viewerStatsMode";

export const INPUT_RATES_HZ = [125, 250, 500, 1000] as const;

export interface InputSettings {
  mouse: Exclude<MouseMode, "gaming">;
  touch: TouchMode;
  rateHz: number;
}

export type StatsMode = "none" | "basic" | "advanced";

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
    if ((mouse === "absolute" || mouse === "relative") && INPUT_RATES_HZ.includes(saved?.rateHz)) {
      return {
        mouse,
        touch: TOUCH_MODES.includes(saved.touch) ? saved.touch : "touchscreen",
        rateHz: saved.rateHz,
      };
    }
  } catch {
    // Fall back to defaults on malformed storage.
  }
  return { mouse: "absolute", touch: "touchscreen", rateHz: 125 };
}

export function saveInputSettings(settings: InputSettings): void {
  writeStorage(INPUT_SETTINGS_KEY, JSON.stringify(settings));
}

export function readAudioMuted(): boolean {
  return readStorage(AUDIO_MUTED_KEY) === "true";
}

export function saveAudioMuted(muted: boolean): void {
  writeStorage(AUDIO_MUTED_KEY, String(muted));
}

export function readStatsMode(): StatsMode {
  const raw = readStorage(STATS_MODE_KEY);
  if (raw === "none" || raw === "basic" || raw === "advanced") return raw;
  return "none";
}

export function saveStatsMode(mode: StatsMode): void {
  writeStorage(STATS_MODE_KEY, mode);
}
