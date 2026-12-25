import assert from "node:assert/strict"
import { afterEach, beforeEach, mock, test } from "node:test"
import {
  controllerControlRect,
  controllerGroupButtons,
  controllerStickValue,
  controllerTriggerValue,
  controllerVisible,
  createControllerSender,
  createInputSender,
  defaultControllerLayout,
  neutralControllerState,
  orientGyroscope,
  parseControllerLayout,
} from "@kumori/web-stream-client"

beforeEach(() => mock.timers.enable({ apis: ["setTimeout", "setInterval"] }))
afterEach(() => mock.timers.reset())

test("layout validation rejects missing controls, unsupported versions, and unsafe sizes", () => {
  const layout = defaultControllerLayout()
  assert.deepEqual(parseControllerLayout(layout), layout)
  assert.equal(parseControllerLayout({ ...layout, version: 3 }), null)
  delete layout.portrait.south
  assert.equal(parseControllerLayout(layout), null)
  const malformed = defaultControllerLayout()
  malformed.landscape.left_axis.size = Infinity
  assert.equal(parseControllerLayout(malformed), null)
  assert.equal(parseControllerLayout(null), null)
})

test("positions stay inside phone, tablet and desktop areas without mutating saved layouts", () => {
  const layout = defaultControllerLayout()
  const saved = structuredClone(layout)
  for (const [width, height] of [
    [296, 286],
    [366, 756],
    [820, 300],
    [1000, 700],
  ]) {
    for (const p of Object.values(layout[width > height ? "landscape" : "portrait"])) {
      const rect = controllerControlRect(p, width, height)
      assert.ok(rect.left >= 0 && rect.top >= 0)
      assert.ok(rect.left + rect.size <= width && rect.top + rect.size <= height)
      assert.ok(rect.size >= 44)
    }
  }
  assert.deepEqual(layout, saved)
})

test("visibility follows primary input capabilities with an explicit override", () => {
  assert.equal(controllerVisible("auto", false, true), false)
  assert.equal(controllerVisible("auto", true, false), true)
  assert.equal(controllerVisible("auto", true, true), false)
  assert.equal(controllerVisible("show", false, true), true)
  assert.equal(controllerVisible("hide", true, false), false)
})

function setup() {
  const channel = {
    readyState: "open",
    bufferedAmount: 0,
    messages: [],
    close() {
      this.closed = true
    },
    send(data) {
      this.messages.push(JSON.parse(data))
    },
  }
  return { channel, sender: createControllerSender(channel) }
}

test("quick repeated button edges survive analog batching and disposal releases input", () => {
  const { channel, sender } = setup()
  const state = neutralControllerState()
  state.left_stick = [0.5, -0.75]
  sender.update(state)
  state.left_stick = [0.8, -0.2]
  sender.update(state)
  state.buttons = ["south"]
  sender.update(state)
  state.buttons = []
  sender.update(state)
  state.buttons = ["south"]
  sender.update(state)
  assert.deepEqual(
    channel.messages.map((message) => message.state.buttons),
    [[], ["south"], [], ["south"]],
  )
  assert.deepEqual(channel.messages[1].state.left_stick, [0.8, -0.2])
  mock.timers.tick(250)
  assert.deepEqual(channel.messages.at(-1).state.buttons, ["south"])
  sender.dispose()
  assert.deepEqual(channel.messages.at(-1).state, neutralControllerState())
  const count = channel.messages.length
  mock.timers.tick(1000)
  assert.equal(channel.messages.length, count)
})

test("disconnected channels drop held state; congestion closes instead of building stale input", () => {
  const { channel, sender } = setup()
  channel.readyState = "closed"
  sender.update({ ...neutralControllerState(), buttons: ["south"] })
  channel.readyState = "open"
  mock.timers.tick(250)
  assert.equal(channel.messages.length, 0)
  channel.bufferedAmount = 20000
  sender.update({ ...neutralControllerState(), buttons: ["south"] })
  assert.equal(channel.closed, true)
  sender.dispose()
})

test("releaseAll clears the controller heartbeat as well as keyboard and mouse input", () => {
  const { channel, sender } = setup()
  sender.update({ ...neutralControllerState(), buttons: ["south"] })
  createInputSender(channel).releaseAll()
  assert.equal(channel.messages.at(-1).type, "releaseAll")
  const count = channel.messages.length
  mock.timers.tick(1000)
  assert.equal(channel.messages.length, count)
  sender.dispose()
})

test("legacy layouts migrate with grouped controls enabled and retain individual placements", () => {
  const legacy = defaultControllerLayout()
  legacy.version = 1
  delete legacy.grid
  delete legacy.triggerMode
  delete legacy.triggerTravelPx
  for (const orientation of ["portrait", "landscape"]) {
    delete legacy[orientation].dpad_group
    delete legacy[orientation].face_group
  }
  legacy.landscape.south.x = 0.37
  const migrated = parseControllerLayout(legacy)
  assert.equal(migrated.version, 2)
  assert.deepEqual(migrated.landscape.south, legacy.landscape.south)
  assert.equal(migrated.landscape.face_group.hidden, false)
  assert.equal(migrated.portrait.dpad_group.hidden, false)
  assert.equal(legacy.version, 1)
  legacy.landscape.face_group = defaultControllerLayout().landscape.face_group
  assert.equal(parseControllerLayout(legacy), null)
})

test("layout validation bounds grid, trigger mode/travel and group size", () => {
  for (const change of [
    { grid: { enabled: true, size: 0 } },
    { grid: { enabled: "yes", size: 16 } },
    { triggerMode: "hair" },
    { triggerTravelPx: 0 },
    { triggerTravelPx: 401 },
  ])
    assert.equal(parseControllerLayout({ ...defaultControllerLayout(), ...change }), null)
  const withoutMode = defaultControllerLayout()
  delete withoutMode.triggerMode
  assert.equal(parseControllerLayout(withoutMode).triggerMode, "analog")
  const digital = { ...defaultControllerLayout(), triggerMode: "digital" }
  assert.equal(parseControllerLayout(digital).triggerMode, "digital")
  const layout = defaultControllerLayout()
  layout.landscape.face_group.size = 240
  assert.ok(parseControllerLayout(layout))
  layout.landscape.face_group.size = 44
  assert.equal(parseControllerLayout(layout), null)
})

test("D-pad sectors produce eight directions and a neutral center", () => {
  for (const [x, y, expected] of [
    [0.5, 0.1, ["dpad_up"]],
    [0.9, 0.1, ["dpad_right", "dpad_up"]],
    [0.9, 0.5, ["dpad_right"]],
    [0.9, 0.9, ["dpad_right", "dpad_down"]],
    [0.5, 0.9, ["dpad_down"]],
    [0.1, 0.9, ["dpad_left", "dpad_down"]],
    [0.1, 0.5, ["dpad_left"]],
    [0.1, 0.1, ["dpad_left", "dpad_up"]],
    [0.5, 0.5, []],
    [1.1, 0.5, []],
  ])
    assert.deepEqual(controllerGroupButtons("dpad_group", x, y), expected)
})

test("face contact supports individual and adjacent buttons with a neutral center dead zone", () => {
  assert.deepEqual(controllerGroupButtons("face_group", 0.5, 0.16), ["north"])
  assert.deepEqual(controllerGroupButtons("face_group", 0.75, 0.25), ["north", "east"])
  assert.deepEqual(controllerGroupButtons("face_group", 0.5, 0.5), [])
  assert.deepEqual(controllerGroupButtons("face_group", -0.1, 0.5), [])
})

test("triggers start at zero and increase only with downward travel", () => {
  assert.equal(controllerTriggerValue(200, 200, 120), 0)
  assert.equal(controllerTriggerValue(200, 140, 120), 0)
  assert.equal(controllerTriggerValue(200, 260, 120), 0.5)
  assert.equal(controllerTriggerValue(200, 260, 60), 1)
  assert.equal(controllerTriggerValue(200, 500, 120), 1)
})

test("floating stick applies radial dead zone and clamps to unit circle", () => {
  assert.deepEqual(controllerStickValue(100, 100, 100, 100, 44), [0, 0])
  assert.deepEqual(controllerStickValue(100, 100, 103, 100, 44), [0, 0])
  const [x, y] = controllerStickValue(100, 100, 144, 100, 44)
  assert.ok(Math.abs(x - 1) < 1e-9 && Math.abs(y) < 1e-9)
  const [cx, cy] = controllerStickValue(100, 100, 200, 200, 44)
  assert.ok(Math.abs(Math.hypot(cx, cy) - 1) < 1e-9)
})

test("gyroscope rotation rate remaps axes for screen orientation angle", () => {
  assert.deepEqual(orientGyroscope([10, 20, 30], 0), [10, 20, 30])
  assert.deepEqual(orientGyroscope([10, 20, 30], 90), [10, -30, 20])
  assert.deepEqual(orientGyroscope([10, 20, 30], 180), [10, -20, -30])
  assert.deepEqual(orientGyroscope([10, 20, 30], 270), [10, 30, -20])
  assert.deepEqual(orientGyroscope([10, 20, 30], -90), [10, 30, -20])
})

test("zero-gyro neutral state sends once without triggering idle heartbeats", () => {
  const { channel, sender } = setup()
  sender.update({ ...neutralControllerState(), gyroscope: [0, 0, 0] })
  assert.equal(channel.messages.length, 1)
  mock.timers.tick(1000)
  assert.equal(channel.messages.length, 1)
  // Held controls with zero gyro still renew on the 250 ms heartbeat.
  sender.update({ ...neutralControllerState(), buttons: ["south"], gyroscope: [0, 0, 0] })
  assert.equal(channel.messages.length, 2)
  mock.timers.tick(250)
  assert.equal(channel.messages.length, 3)
  sender.dispose()
})
