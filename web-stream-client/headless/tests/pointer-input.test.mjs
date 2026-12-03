import assert from "node:assert/strict"
import test from "node:test"
import { createInputSender } from "@kumori/web-stream-client"
import { attachPointerInput, toVideoFraction, toWheelUnits } from "@kumori/web-stream-client"

// A 1600×900 box showing a 1000×1000 video: scaled to 900×900 with 350 px bars left and right.
const box = { left: 100, top: 50, width: 1600, height: 900 }
const video = { videoWidth: 1000, videoHeight: 1000 }
const at = (x, y) => ({ clientX: box.left + x, clientY: box.top + y })

test("maps points to fractions of the content area, excluding the letterbox", () => {
  assert.deepEqual(toVideoFraction(at(350, 0), box, video), { x: 0, y: 0 })
  assert.deepEqual(toVideoFraction(at(800, 450), box, video), { x: 0.5, y: 0.5 })
  assert.deepEqual(toVideoFraction(at(1250, 900), box, video), { x: 1, y: 1 })
  assert.equal(toVideoFraction(at(349, 450), box, video), null)
  assert.equal(toVideoFraction(at(1251, 450), box, video), null)
})

test("handles bars above and below", () => {
  const wide = { videoWidth: 3200, videoHeight: 900 } // 1600×450 with 225 px bars
  assert.deepEqual(toVideoFraction(at(400, 225), box, wide), { x: 0.25, y: 0 })
  assert.equal(toVideoFraction(at(400, 224), box, wide), null)
})

test("clamps to the content edge when asked", () => {
  assert.deepEqual(toVideoFraction(at(0, 450), box, video, { clamp: true }), { x: 0, y: 0.5 })
  assert.deepEqual(toVideoFraction({ clientX: 5000, clientY: -10 }, box, video, { clamp: true }), {
    x: 1,
    y: 0,
  })
})

test("returns null until the video size is known", () => {
  assert.equal(toVideoFraction(at(800, 450), box, { videoWidth: 0, videoHeight: 0 }), null)
})

test("converts wheel deltas to Windows wheel units, positive down and right", () => {
  assert.deepEqual(toWheelUnits({ deltaX: 0, deltaY: 100, deltaMode: 0 }), { dx: 0, dy: 120 })
  assert.deepEqual(toWheelUnits({ deltaX: 0, deltaY: -3, deltaMode: 1 }), { dx: 0, dy: -120 })
  assert.deepEqual(toWheelUnits({ deltaX: 50, deltaY: 0, deltaMode: 0 }), { dx: 60, dy: 0 })
  assert.deepEqual(toWheelUnits({ deltaX: 0, deltaY: 1, deltaMode: 2 }), { dx: 0, dy: 120 })
})

test("a game lock release sends one Escape after clearing held input and skips teardown", (t) => {
  const previousDocument = globalThis.document
  const document = new EventTarget()
  const video = new EventTarget()
  const messages = []
  const changes = []
  function lock(element) {
    document.pointerLockElement = element
    document.dispatchEvent(new Event("pointerlockchange"))
  }
  document.exitPointerLock = () => lock(null)
  globalThis.document = document
  t.after(() => {
    globalThis.document = previousDocument
  })
  const sender = createInputSender({
    readyState: "open",
    send(data) {
      messages.push(JSON.parse(data))
    },
  })
  const detach = attachPointerInput(video, sender, "relative", "trackpad", {
    onChange: (locked) => changes.push(locked),
    sendEscapeOnRelease: true,
  })

  lock(video)
  sender.key("KeyW", true)
  lock(null)
  assert.deepEqual(messages, [
    { type: "key", code: "KeyW", down: true },
    { type: "releaseAll" },
    { type: "key", code: "Escape", down: true },
    { type: "key", code: "Escape", down: false },
  ])

  messages.length = 0
  lock(null)
  lock({})
  lock(null)
  lock(video)
  detach()
  assert.deepEqual(changes, [true, false, true])
  assert.equal(document.pointerLockElement, null)
  assert.ok(messages.every(({ type }) => type === "releaseAll"))
})

function gamingInput(t, { initial = "relative", denyRelock = false } = {}) {
  const previousDocument = globalThis.document
  const document = new EventTarget()
  const video = Object.assign(new EventTarget(), {
    videoWidth: 1000,
    videoHeight: 1000,
    getBoundingClientRect: () => box,
    setPointerCapture() {},
  })
  globalThis.document = document
  const lock = (element) => {
    document.pointerLockElement = element
    document.dispatchEvent(new Event("pointerlockchange"))
  }
  document.exitPointerLock = () => lock(null)
  let attempts = 0
  let activated = false
  let deny = false
  video.requestPointerLock = async () => {
    attempts++
    if (deny) throw new Error("Pointer lock denied")
    lock(video)
  }

  let mode = initial
  let stateChanged
  const messages = []
  const changes = []
  const trackpad = []
  const sender = createInputSender(
    {
      readyState: "open",
      send(data) {
        messages.push(JSON.parse(data))
      },
    },
    { now: () => 0 },
  )
  const detach = attachPointerInput(
    video,
    sender,
    "gaming",
    "trackpad",
    {
      onChange: (locked, automatic) => changes.push([locked, automatic]),
      sendEscapeOnRelease: true,
    },
    {
      state: {
        getSnapshot: () => mode,
        subscribe(listener) {
          stateChanged = listener
          return () => {
            stateChanged = undefined
          }
        },
      },
      canRelock: () => true,
      hasUserActivation: () => activated,
      onTrackpad: (active) => trackpad.push(active),
      shouldSendEscape: () => true,
    },
  )
  t.after(() => {
    detach()
    globalThis.document = previousDocument
  })
  return {
    lock: () => lock(video),
    userUnlock: () => lock(null),
    select(modeFromAgent) {
      deny = denyRelock && modeFromAgent === "relative"
      mode = modeFromAgent
      stateChanged()
    },
    pointer(type, attributes = {}) {
      video.dispatchEvent(
        Object.assign(new Event(type), {
          ...at(800, 450),
          pointerType: "mouse",
          pointerId: 1,
          button: 0,
          buttons: 1,
          ...attributes,
        }),
      )
    },
    setActivation(active) {
      activated = active
    },
    attempts: () => attempts,
    sender,
    messages,
    changes,
    trackpad,
  }
}

test("Gaming unlocks for a menu, preserves keyboard state and positions the first click", (t) => {
  const input = gamingInput(t)
  input.lock()
  input.sender.key("KeyW", true)
  input.sender.button(1, true)
  input.sender.moveBy(8, 9)
  input.sender.moveBy(12, 15)
  input.messages.length = 0
  input.select("absolute")
  input.pointer("pointerdown")
  input.sender.key("KeyW", false)
  assert.deepEqual(input.changes, [
    [true, undefined],
    [false, true],
  ])
  assert.deepEqual(input.messages, [
    { type: "button", button: 1, down: false },
    { type: "move", x: 0.5, y: 0.5 },
    { type: "button", button: 0, down: true },
    { type: "key", code: "KeyW", down: false },
  ])
  input.select("relative")
  assert.equal(input.attempts(), 1)
  assert.deepEqual(input.changes.at(-1), [true, undefined])
})

test("user Escape is sent once and Gaming waits for a click to recapture", (t) => {
  const input = gamingInput(t)
  input.lock()
  input.userUnlock()
  input.select("absolute")
  input.select("relative")
  assert.equal(input.attempts(), 0)
  assert.deepEqual(input.messages, [
    { type: "releaseAll" },
    { type: "key", code: "Escape", down: true },
    { type: "key", code: "Escape", down: false },
  ])
  input.pointer("pointerdown")
  assert.equal(input.attempts(), 1)
  assert.equal(input.messages.length, 3)
})

test("a menu click after Escape authorizes capture only when mouselook resumes", (t) => {
  const input = gamingInput(t)
  input.lock()
  input.userUnlock()
  input.select("absolute")

  // A settings click stays absolute. A later click resumes mouselook.
  input.setActivation(true)
  input.pointer("pointerdown")
  input.pointer("pointerup")
  assert.equal(input.attempts(), 0)
  input.setActivation(false)
  input.setActivation(true)
  input.pointer("pointerdown")
  input.select("relative")
  input.pointer("pointerup")

  assert.equal(input.attempts(), 1)
  assert.deepEqual(input.messages.slice(-3), [
    { type: "move", x: 0.5, y: 0.5 },
    { type: "button", button: 0, down: true },
    { type: "button", button: 0, down: false },
  ])
})

test("a menu click with expired activation leaves capture on click", (t) => {
  const input = gamingInput(t)
  input.lock()
  input.userUnlock()
  input.select("absolute")
  input.setActivation(true)
  input.pointer("pointerdown")
  input.pointer("pointerup")
  input.setActivation(false)
  input.select("relative")
  assert.equal(input.attempts(), 0)
  input.pointer("pointerdown")
  assert.equal(input.attempts(), 1)
})

test("denied menu re-lock leaves capture on click without forwarding that click", async (t) => {
  const input = gamingInput(t, { denyRelock: true })
  input.lock()
  input.select("absolute")
  input.select("relative")
  await new Promise(setImmediate)
  assert.equal(input.attempts(), 2)
  input.pointer("pointerdown")
  assert.equal(input.attempts(), 3)
  assert.deepEqual(input.messages, [])
})

test("Gaming uses the streamed cursor for trackpad input until mouse activity", (t) => {
  const input = gamingInput(t, { initial: "absolute" })
  input.pointer("pointerdown", { pointerType: "touch" })
  input.pointer("pointercancel", { pointerType: "touch" })
  input.pointer("pointermove", { button: -1, buttons: 0 })
  assert.deepEqual(input.trackpad, [true, false])
})
