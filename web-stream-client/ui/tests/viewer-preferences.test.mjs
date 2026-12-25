import assert from "node:assert/strict"
import test from "node:test"
import {
  readStreamSettings,
  readAudioSettings,
  saveAudioSettings,
  readInputSettings,
} from "../src/viewer/saved-settings.ts"

test("shared viewer ignores old standalone preferences and retains embedded keys", (t) => {
  const values = new Map([
    ["streamSettings", JSON.stringify({ height: 480, framerate: 30, bitrateKbps: 1000 })],
    ["audioMuted", "true"],
  ])
  globalThis.localStorage = {
    getItem: (key) => values.get(key) ?? null,
    setItem: (key, value) => values.set(key, value),
  }
  t.after(() => delete globalThis.localStorage)
  assert.equal(readStreamSettings(), undefined)
  assert.deepEqual(readAudioSettings(), { volume: 1, muted: false })
  assert.equal(readInputSettings().mouse, "gaming")
  saveAudioSettings({ volume: 0.4, muted: true })
  assert.deepEqual(JSON.parse(values.get("kumori.viewerAudio")), { volume: 0.4, muted: true })
  assert.deepEqual(readAudioSettings(), { volume: 0.4, muted: true })
  const embedded = { height: 720, framerate: 60, bitrateKbps: 8000 }
  values.set("kumori.viewerStreamSettings", JSON.stringify(embedded))
  assert.deepEqual(readStreamSettings(), embedded)
})
