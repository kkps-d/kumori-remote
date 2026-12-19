import assert from "node:assert/strict"
import test from "node:test"
import {
  attachRemoteInput,
  attachStreamPlayback,
  observeStreamStats,
  observeEncodingStats,
  observeFramePacing,
} from "@kumori/web-stream-client"

const flush = () => new Promise(setImmediate)
class Surface extends EventTarget {
  listeners = new Map()
  addEventListener(type, listener, options) {
    super.addEventListener(type, listener, options)
    if (!this.listeners.has(type)) this.listeners.set(type, new Set())
    this.listeners.get(type).add(listener)
  }
  removeEventListener(type, listener, options) {
    super.removeEventListener(type, listener, options)
    this.listeners.get(type)?.delete(listener)
  }
  count() {
    return [...this.listeners.values()].reduce((count, listeners) => count + listeners.size, 0)
  }
}

test("input binding releases held input and removes listeners once", (t) => {
  const page = Object.assign(new Surface(), {
    exitPointerLock() {
      this.pointerLockElement = null
    },
  })
  const previous = globalThis.document
  globalThis.document = page
  t.after(() => {
    globalThis.document = previous
  })
  const stage = new Surface(),
    video = new Surface()
  const messages = []
  const channel = Object.assign(new Surface(), {
    readyState: "open",
    send: (data) => messages.push(JSON.parse(data)),
  })
  const binding = attachRemoteInput({
    connection: { input: channel },
    stage,
    video,
    mouse: "relative",
    touch: "trackpad",
    rateHz: 125,
    onLeaveKeyboard() {},
  })
  binding.sender.key("KeyW", true)
  binding.sender.moveBy(2, 1)
  binding.sender.moveBy(3, 1)
  binding.dispose()
  const count = messages.length
  binding.dispose()
  assert.equal(messages.length, count)
  assert.equal(messages.at(-1).type, "releaseAll")
  assert.equal(page.count() + stage.count() + video.count() + channel.count(), 0)
  stage.dispatchEvent(Object.assign(new Event("keydown"), { code: "KeyA" }))
  assert.equal(messages.length, count)
})

test("disposing old playback cannot mute or detach a replacement", async () => {
  let fail
  const video = {
    muted: false,
    play: () =>
      new Promise((_, reject) => {
        fail = reject
      }),
  }
  const first = attachStreamPlayback(video, {})
  const nextStream = {}
  video.play = async () => {}
  first.dispose()
  const second = attachStreamPlayback(video, nextStream)
  fail(new DOMException("blocked", "NotAllowedError"))
  await flush()
  assert.equal(video.muted, false)
  assert.equal(video.srcObject, nextStream)
  first.dispose()
  assert.equal(video.srcObject, nextStream)
  second.dispose()
  assert.equal(video.srcObject, null)
})

test("playback reports blocked audio and retries inside an unmute gesture", async () => {
  let calls = 0
  const video = {
    muted: false,
    async play() {
      if (++calls === 1) throw new DOMException("blocked", "NotAllowedError")
    },
  }
  const binding = attachStreamPlayback(video, {})
  await flush()
  assert.deepEqual(binding.getSnapshot(), { muted: true, blocked: true })
  binding.setMuted(false)
  assert.equal(calls, 3)
  await flush()
  assert.deepEqual(binding.getSnapshot(), { muted: false, blocked: false })
  binding.dispose()
})

test("statistics stop suppresses late samples and all subsequent polls", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] })
  let resolveStats, resolveEncoding, encodingSignal
  let reads = 0,
    samples = 0
  const connection = {
    peerConnection: {
      getStats() {
        reads++
        return new Promise((resolve) => {
          resolveStats = resolve
        })
      },
    },
    getEncodingStats(signal) {
      encodingSignal = signal
      reads++
      return new Promise((resolve) => {
        resolveEncoding = resolve
      })
    },
  }
  const stopStats = observeStreamStats(connection, () => samples++)
  const stopEncoding = observeEncodingStats(connection, () => samples++)
  stopStats()
  stopStats()
  stopEncoding()
  assert.equal(encodingSignal.aborted, true)
  resolveStats(new Map())
  resolveEncoding({ totalEncodeTimeMs: 1, framesEncoded: 1 })
  await flush()
  t.mock.timers.tick(10000)
  assert.equal(reads, 2)
  assert.equal(samples, 0)
})

test("frame observation resets on visibility changes and removes all callbacks", (t) => {
  t.mock.timers.enable({ apis: ["setInterval"] })
  const page = Object.assign(new Surface(), { hidden: false })
  const callbacks = new Map(),
    animations = new Map()
  let id = 0,
    summaries = 0
  const oldRequest = globalThis.requestAnimationFrame,
    oldCancel = globalThis.cancelAnimationFrame
  globalThis.requestAnimationFrame = (callback) => {
    animations.set(++id, callback)
    return id
  }
  globalThis.cancelAnimationFrame = (key) => animations.delete(key)
  t.after(() => {
    globalThis.requestAnimationFrame = oldRequest
    globalThis.cancelAnimationFrame = oldCancel
  })
  const video = {
    ownerDocument: page,
    requestVideoFrameCallback(callback) {
      callbacks.set(++id, callback)
      return id
    },
    cancelVideoFrameCallback(key) {
      callbacks.delete(key)
    },
  }
  const stop = observeFramePacing(video, {
    onUpdate() {},
    onSummary() {
      summaries++
    },
  })
  assert.equal(callbacks.size, 1)
  page.hidden = true
  page.dispatchEvent(new Event("visibilitychange"))
  assert.equal(callbacks.size + animations.size, 0)
  page.hidden = false
  page.dispatchEvent(new Event("visibilitychange"))
  assert.equal(callbacks.size, 1)
  stop()
  stop()
  const count = summaries
  t.mock.timers.tick(1000)
  assert.equal(summaries, count)
  assert.equal(page.count() + callbacks.size + animations.size, 0)
})

test("a pointer lock granted after input disposal is released", async (t) => {
  const page = Object.assign(new Surface(), {
    exitPointerLock() {
      this.pointerLockElement = null
    },
  })
  const previous = globalThis.document
  globalThis.document = page
  t.after(() => {
    globalThis.document = previous
  })
  let grant
  const video = Object.assign(new Surface(), {
    requestPointerLock: () =>
      new Promise((resolve) => {
        grant = () => {
          page.pointerLockElement = video
          resolve()
        }
      }),
  })
  const channel = Object.assign(new Surface(), { readyState: "open", send() {} })
  const binding = attachRemoteInput({
    connection: { input: channel },
    stage: new Surface(),
    video,
    mouse: "relative",
    touch: "trackpad",
    rateHz: 125,
    onLeaveKeyboard() {},
  })
  video.dispatchEvent(
    Object.assign(new Event("pointerdown"), { pointerType: "mouse", button: 0, buttons: 1 }),
  )
  binding.dispose()
  grant()
  await flush()
  assert.equal(page.pointerLockElement, null)
})

test("gaming mode locks keyboard in fullscreen and forwards Escape without duplicating on unlock", async (t) => {
  let lockCalls = 0
  let unlockCalls = 0
  const stage = new Surface()
  const video = new Surface()
  const fullscreenRoot = {
    contains: (node) => node === stage || node === fullscreenRoot,
  }
  const page = Object.assign(new Surface(), {
    fullscreenElement: null,
    pointerLockElement: video,
    hidden: false,
    hasFocus: () => true,
    exitPointerLock() {
      this.pointerLockElement = null
    },
  })
  const prevDoc = globalThis.document
  const prevWin = globalThis.window
  const prevNav = Object.getOwnPropertyDescriptor(globalThis, "navigator")
  globalThis.document = page
  globalThis.window = { isSecureContext: true }
  Object.defineProperty(globalThis, "navigator", {
    configurable: true,
    value: {
      keyboard: {
        async lock() {
          lockCalls++
        },
        unlock() {
          unlockCalls++
        },
      },
    },
  })
  t.after(() => {
    globalThis.document = prevDoc
    globalThis.window = prevWin
    if (prevNav) Object.defineProperty(globalThis, "navigator", prevNav)
  })

  const messages = []
  const channel = Object.assign(new Surface(), {
    readyState: "open",
    send: (data) => messages.push(JSON.parse(data)),
  })
  const binding = attachRemoteInput({
    connection: {
      input: channel,
      gamingMouse: { subscribe: () => () => {}, getSnapshot: () => "relative" },
    },
    stage,
    video,
    mouse: "gaming",
    touch: "direct",
    rateHz: 125,
    onLeaveKeyboard() {},
  })

  // Enter fullscreen (ancestor of stage): Keyboard Lock engages.
  page.fullscreenElement = fullscreenRoot
  page.dispatchEvent(new Event("fullscreenchange"))
  await flush()
  assert.equal(lockCalls, 1)

  // While keyboard-locked in fullscreen, Escape is forwarded directly to the game.
  messages.length = 0
  const escDown = Object.assign(new Event("keydown", { cancelable: true }), { code: "Escape" })
  stage.dispatchEvent(escDown)
  assert.equal(escDown.defaultPrevented, true)
  assert.deepEqual(
    messages.filter((m) => m.type === "key"),
    [{ type: "key", code: "Escape", down: true }],
  )

  // Holding Escape exits fullscreen and pointer lock: releaseAll runs, without a duplicate Escape tap.
  messages.length = 0
  const unlocksBeforeExit = unlockCalls
  page.fullscreenElement = null
  page.dispatchEvent(new Event("fullscreenchange"))
  assert.equal(unlockCalls, unlocksBeforeExit + 1)
  page.pointerLockElement = null
  page.dispatchEvent(new Event("pointerlockchange"))
  assert.equal(
    messages.some((m) => m.type === "key" && m.code === "Escape"),
    false,
  )

  binding.dispose()
})
