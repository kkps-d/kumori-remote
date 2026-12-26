import assert from "node:assert/strict"
import { readFile } from "node:fs/promises"
import { stripTypeScriptTypes } from "node:module"
import test from "node:test"

const source = (
  await readFile(new URL("../src/viewer/simple-settings.ts", import.meta.url), "utf8")
).replace(
  'from "@kumori/web-stream-client"',
  `from "${import.meta.resolve("@kumori/web-stream-client")}"`,
)
const compiled = stripTypeScriptTypes(source, { mode: "transform" })
const { qualityOptions, resolveSimpleStreamSettings } = await import(
  `data:text/javascript;base64,${Buffer.from(compiled).toString("base64")}`
)

function info(width = 1920, height = 1080) {
  return {
    source: { width, height },
    limits: { resolution: { width, height }, bitrateKbps: 25000 },
    encoders: [
      { id: "nvenc", available: false },
      { id: "vaapi", available: true },
      { id: "x264", available: true },
    ],
  }
}

test("fixed quality presets respect both resolution limits and source aspect ratio", () => {
  assert.deepEqual(
    qualityOptions(info(1280, 720)).map((option) => option.available),
    [true, true, false],
  )
  assert.deepEqual(
    qualityOptions(info(854, 480)).map((option) => option.available),
    [true, false, false],
  )
  assert.deepEqual(resolveSimpleStreamSettings(info(2560, 1080)), {
    width: 2560,
    height: 1080,
    bitrateKbps: 15000,
    encoder: "vaapi",
  })
  assert.deepEqual(resolveSimpleStreamSettings(info(1080, 1920), 720), {
    width: 406,
    height: 720,
    bitrateKbps: 10000,
    encoder: "vaapi",
  })
  const widthLimited = info()
  widthLimited.limits.resolution.width = 1280
  assert.equal(qualityOptions(widthLimited)[2].available, false)
})

test("simple mode clamps saved quality and selects the highest priority available encoder", () => {
  assert.deepEqual(resolveSimpleStreamSettings(info(1280, 720), 1080), {
    width: 1280,
    height: 720,
    bitrateKbps: 10000,
    encoder: "vaapi",
  })
  assert.deepEqual(resolveSimpleStreamSettings(info(), 480), {
    width: 854,
    height: 480,
    bitrateKbps: 6000,
    encoder: "vaapi",
  })
  assert.equal(resolveSimpleStreamSettings(info(), null).height, 1080)
  assert.equal(resolveSimpleStreamSettings(info(), 240).height, 480)
  const softwareOnly = info()
  softwareOnly.encoders[1].available = null
  assert.equal(resolveSimpleStreamSettings(softwareOnly).encoder, "x264")
})

test("simple mode caps preset bitrate at the stream limit", () => {
  const capped = info()
  capped.limits.bitrateKbps = 12000
  assert.deepEqual(resolveSimpleStreamSettings(capped), {
    width: 1920,
    height: 1080,
    bitrateKbps: 12000,
    encoder: "vaapi",
  })
})

test("a source below Low retains its native resolution without offering an invalid preset", () => {
  const small = info(640, 360)
  assert.ok(qualityOptions(small).every((option) => !option.available))
  assert.deepEqual(resolveSimpleStreamSettings(small), { encoder: "vaapi" })
})
