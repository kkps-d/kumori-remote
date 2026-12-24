const controls = [...document.querySelectorAll("[data-button], [data-stick], [data-trigger]")]
const connection = document.querySelector("#connection")
const connectButton = document.querySelector("#connect")
const resetButton = document.querySelector("#reset")
const modeStatus = document.querySelector("#mode-status")
const gestures = new Map()
const queue = []
const touchInstructions = "Drag sticks and triggers. Press and hold buttons."
const leaseMs = 1000

function neutralState() {
  return { buttons: [], left_stick: [0, 0], right_stick: [0, 0], left_trigger: 0, right_trigger: 0 }
}

const neutral = JSON.stringify(neutralState())
let current = neutral
let connected = false
let sending = false
let mode = "touch"
let gamepadIndex
let gamepadFrame
let waitForNeutral = false

function setModeStatus(text) {
  if (modeStatus.textContent !== text) modeStatus.textContent = text
}

function syncControls() {
  for (const control of controls) control.disabled = !connected || mode !== "touch"
  resetButton.disabled = !connected
}

function render(state) {
  for (const control of controls) {
    const { button, stick, trigger } = control.dataset
    if (button) {
      control.toggleAttribute("data-active", state.buttons.includes(button))
    } else if (stick) {
      const [x, y] = state[stick]
      control.style.setProperty("--x", `${50 + x * 34}%`)
      control.style.setProperty("--y", `${50 + y * 34}%`)
      control.toggleAttribute("data-active", x !== 0 || y !== 0)
    } else {
      const percent = `${Math.round(state[trigger] * 100)}%`
      control.style.setProperty("--pressure", percent)
      control.querySelector("[data-value]").textContent = percent
    }
  }
}

function failed(message) {
  connected = false
  queue.length = 0
  gestures.clear()
  current = neutral
  render(neutralState())
  syncControls()
  connection.textContent = message
  connection.setAttribute("data-error", "")
  connectButton.hidden = false
}

async function connect() {
  connectButton.hidden = true
  connection.removeAttribute("data-error")
  connection.textContent = "Connecting to the API…"
  try {
    const response = await fetch("/device", { signal: AbortSignal.timeout(3000) })
    if (!response.ok) throw new Error()
    const { profile } = await response.json()
    const dualsense = profile === "dualsense"
    if (dualsense) {
      const faceLabels = {
        north: ["Tri", "Triangle"],
        west: ["Sq", "Square"],
        east: ["O", "Circle"],
        south: ["X", "Cross"],
      }
      for (const [name, [label, accessibleName]] of Object.entries(faceLabels)) {
        const face = document.querySelector(`[data-button="${name}"]`)
        face.textContent = label
        face.setAttribute("aria-label", accessibleName)
      }
      document.querySelector('[data-button="left_bumper"]').textContent = "L1"
      document.querySelector('[data-button="right_bumper"]').textContent = "R1"
      document.querySelector('[data-trigger="left_trigger"] [data-label]').textContent = "L2"
      document.querySelector('[data-trigger="right_trigger"] [data-label]').textContent = "R2"
    }
    connection.textContent = dualsense ? "Connected · DualSense" : "Connected · Xbox 360"
    connected = true
    syncControls()
  } catch {
    failed("API unavailable. Start virtual-gamepad and reconnect.")
  }
}

async function sendQueued() {
  if (sending) return
  sending = true
  try {
    while (queue.length) {
      const { body } = queue.shift()
      const options = { keepalive: true, signal: AbortSignal.timeout(1500) }
      const response =
        body === null
          ? await fetch("/state", { ...options, method: "DELETE" })
          : await fetch("/state", {
              ...options,
              method: "PUT",
              headers: { "Content-Type": "application/json" },
              body: `{"state":${body},"hold_ms":${leaseMs}}`,
            })
      if (!response.ok) throw new Error()
    }
  } catch {
    failed("Could not send input. Reconnect to the API.")
  } finally {
    sending = false
  }
}

function publish(state, motion = false) {
  if (!connected) return
  state.buttons.sort()
  const body = JSON.stringify(state)
  if (body === current) return
  current = body
  render(state)
  if (motion && queue.at(-1)?.motion) queue.pop()
  // Drop a stalled backlog and let the short lease release the remote controller.
  if (queue.length >= 32) {
    failed("Input fell behind. Reconnect to the API.")
    return
  }
  queue.push({ body, motion })
  void sendQueued()
}

function releaseAll(force = false) {
  gestures.clear()
  const needsReset = current !== neutral || queue.length > 0 || force
  if (mode === "bluetooth" && needsReset) waitForNeutral = true
  current = neutral
  render(neutralState())
  if (!needsReset || !connected) return
  queue.length = 0
  queue.push({ body: null })
  void sendQueued()
}

setInterval(() => {
  if (connected && current !== neutral && !sending) {
    queue.push({ body: current })
    void sendQueued()
  }
}, 250)

function removeOpposingButtons(state) {
  for (const [first, second] of [
    ["dpad_left", "dpad_right"],
    ["dpad_up", "dpad_down"],
  ]) {
    if (state.buttons.includes(first) && state.buttons.includes(second)) {
      state.buttons = state.buttons.filter((button) => button !== first && button !== second)
    }
  }
  return state
}

function touchState() {
  const state = neutralState()
  for (const { control, value } of gestures.values()) {
    const { button, stick, trigger } = control.dataset
    if (button && !state.buttons.includes(button)) state.buttons.push(button)
    if (stick) state[stick] = value
    if (trigger) state[trigger] = value
  }
  return removeOpposingButtons(state)
}

function position(control, event) {
  const rect = control.getBoundingClientRect()
  if (control.dataset.trigger) {
    return (
      Math.round(Math.max(0, Math.min(1, (event.clientX - rect.left) / rect.width)) * 100) / 100
    )
  }
  if (control.dataset.stick) {
    const x = ((event.clientX - rect.left) / rect.width) * 2 - 1
    const y = ((event.clientY - rect.top) / rect.height) * 2 - 1
    const scale = Math.max(1, Math.hypot(x, y))
    return [Math.round((x / scale) * 100) / 100, Math.round((y / scale) * 100) / 100]
  }
  return true
}

function releaseGesture(id) {
  if (gestures.delete(id)) publish(touchState())
}

const arrows = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }
for (const control of controls) {
  control.addEventListener("contextmenu", (event) => event.preventDefault())
  control.addEventListener("pointerdown", (event) => {
    if (control.disabled || event.button !== 0) return
    event.preventDefault()
    control.setPointerCapture(event.pointerId)
    gestures.set(event.pointerId, { control, value: position(control, event) })
    publish(touchState())
  })
  control.addEventListener("pointermove", (event) => {
    const gesture = gestures.get(event.pointerId)
    if (!gesture || control.dataset.button) return
    gesture.value = position(control, event)
    publish(touchState(), true)
  })
  for (const event of ["pointerup", "pointercancel", "lostpointercapture"]) {
    control.addEventListener(event, ({ pointerId }) => releaseGesture(pointerId))
  }
  control.addEventListener("keydown", (event) => {
    const value = control.dataset.stick
      ? arrows[event.key]
      : event.key === " " || event.key === "Enter"
        ? 1
        : undefined
    if (value === undefined || control.disabled) return
    event.preventDefault()
    if (event.repeat) return
    gestures.set(event.code, { control, value })
    publish(touchState())
  })
  control.addEventListener("keyup", (event) => {
    if (!gestures.has(event.code)) return
    event.preventDefault()
    releaseGesture(event.code)
  })
  control.addEventListener("blur", () => {
    for (const [id, gesture] of gestures) {
      if (typeof id === "string" && gesture.control === control) releaseGesture(id)
    }
  })
}

const standardButtons = [
  [0, "south"],
  [1, "east"],
  [2, "west"],
  [3, "north"],
  [4, "left_bumper"],
  [5, "right_bumper"],
  [10, "left_stick"],
  [11, "right_stick"],
  [12, "dpad_up"],
  [13, "dpad_down"],
  [14, "dpad_left"],
  [15, "dpad_right"],
]

function readStick(gamepad, index) {
  const x = gamepad.axes[index] ?? 0
  const y = gamepad.axes[index + 1] ?? 0
  return Math.hypot(x, y) < 0.08 ? [0, 0] : [Math.round(x * 100) / 100, Math.round(y * 100) / 100]
}

function pollGamepad() {
  if (mode !== "bluetooth") return
  gamepadFrame = requestAnimationFrame(pollGamepad)
  if (document.hidden || !document.hasFocus()) return
  let pads
  try {
    pads = [...navigator.getGamepads()].filter((pad) => pad?.connected)
  } catch {
    setModeStatus("Gamepad input is unavailable in this browser.")
    return
  }
  let gamepad
  if (gamepadIndex === undefined) {
    gamepad = pads.find((pad) => pad.mapping === "standard")
  } else {
    gamepad = pads.find((pad) => pad.index === gamepadIndex && pad.mapping === "standard")
    if (!gamepad) {
      releaseAll()
      waitForNeutral = false
      gamepadIndex = undefined
    }
  }
  if (!gamepad) {
    setModeStatus(
      pads.length
        ? "Connect a controller with a standard browser mapping."
        : "Pair your controller in system settings, then press a button.",
    )
    return
  }
  gamepadIndex = gamepad.index
  const state = removeOpposingButtons({
    buttons: standardButtons
      .filter(([index]) => gamepad.buttons[index]?.pressed)
      .map(([, name]) => name)
      .sort(),
    left_stick: readStick(gamepad, 0),
    right_stick: readStick(gamepad, 2),
    left_trigger: Math.round((gamepad.buttons[6]?.value ?? 0) * 100) / 100,
    right_trigger: Math.round((gamepad.buttons[7]?.value ?? 0) * 100) / 100,
  })
  if (waitForNeutral) {
    if (JSON.stringify(state) !== neutral) {
      setModeStatus("Release the controller inputs to resume.")
      return
    }
    waitForNeutral = false
  }
  setModeStatus(gamepad.id || "Controller connected")
  const previous = JSON.parse(current)
  const motion =
    current !== neutral &&
    JSON.stringify(state) !== neutral &&
    state.buttons.join(",") === previous.buttons.join(",")
  publish(state, motion)
}

for (const input of document.querySelectorAll('input[name="mode"]')) {
  input.addEventListener("change", () => {
    cancelAnimationFrame(gamepadFrame)
    releaseAll()
    mode = input.value
    gamepadIndex = undefined
    waitForNeutral = false
    syncControls()
    if (mode === "bluetooth") {
      setModeStatus("Pair your controller in system settings, then press a button.")
      gamepadFrame = requestAnimationFrame(pollGamepad)
    } else {
      setModeStatus(touchInstructions)
    }
  })
}

window.addEventListener("blur", () => releaseAll())
window.addEventListener("pagehide", () => releaseAll())
document.addEventListener("visibilitychange", () => {
  if (document.hidden) releaseAll()
})
connectButton.addEventListener("click", connect)
resetButton.addEventListener("click", () => releaseAll(true))
syncControls()
void connect()
