import assert from "node:assert/strict"
import { afterEach, beforeEach, mock, test } from "node:test"
import {
  controllerControlRect,
  controllerVisible,
  createControllerSender,
  createInputSender,
  defaultControllerLayout,
  neutralControllerState,
  parseControllerLayout,
} from "@kumori/web-stream-client"

beforeEach(() => mock.timers.enable({ apis: ["setTimeout", "setInterval"] }))
afterEach(() => mock.timers.reset())

test("layout validation rejects missing controls, unsupported versions, and unsafe sizes", () => {
  const layout = defaultControllerLayout()
  assert.deepEqual(parseControllerLayout(layout), layout)
  assert.equal(parseControllerLayout({ ...layout, version: 2 }), null)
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
