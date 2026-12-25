import {
  GAMEPAD_BUTTONS,
  controllerGroupButtons,
  controllerStickValue,
  controllerTriggerValue,
  orientGyroscope,
  type GamepadButton,
  GAMEPAD_CONTROLS,
  neutralControllerState,
  type ControllerState,
  type GamepadControl,
  type TriggerMode,
} from "./gamepad.ts"

export interface ControllerInputOptions {
  surface: HTMLElement
  onState: (state: ControllerState) => void
  gyro?: boolean
  haptics?: boolean
  triggerMode?: TriggerMode
  triggerTravelPx?: number
}

/** Binds any DOM controls marked with data-controller-control. It owns no transport or markup. */
export function attachControllerInput({
  surface,
  onState,
  triggerMode = "analog",
  triggerTravelPx = 120,
  gyro = false,
  haptics = false,
}: ControllerInputOptions) {
  if (!Number.isFinite(triggerTravelPx) || triggerTravelPx <= 0)
    throw new RangeError("triggerTravelPx must be a positive finite distance")
  const gestures = new Map<
    number | string,
    {
      control: HTMLElement
      bounds: DOMRect
      id: GamepadControl
      value: [number, number] | number | GamepadButton[]
      startX: number
      startY: number
    }
  >()
  let previousButtons = new Set<GamepadButton>()
  let previousTriggers = { left: false, right: false }
  let rotation: [number, number, number] = [0, 0, 0]
  let motionExpiry: ReturnType<typeof setTimeout> | undefined
  let frame: number | undefined
  let disposed = false
  const win = surface.ownerDocument.defaultView!
  const doc = surface.ownerDocument
  const abort = new AbortController()
  const options = { signal: abort.signal }

  function publish() {
    if (frame !== undefined) win.cancelAnimationFrame(frame)
    frame = undefined
    const state = neutralControllerState()
    if (gyro) state.gyroscope = [...rotation]
    const activeByControl = new Map<
      GamepadControl,
      typeof gestures extends Map<unknown, infer V> ? V : never
    >()
    for (const gesture of gestures.values()) {
      const { id, value, control } = gesture
      if (!activeByControl.has(id)) activeByControl.set(id, gesture)
      if (id === "dpad_group" || id === "face_group") {
        for (const button of value as GamepadButton[]) {
          const child = control.querySelector(`[data-controller-control="${button}"]`)
          if (!state.buttons.includes(button) && child && !child.matches(":disabled"))
            state.buttons.push(button)
        }
      } else if (id === "left_axis") state.left_stick = value as [number, number]
      else if (id === "right_axis") state.right_stick = value as [number, number]
      else if (id === "left_trigger" || id === "right_trigger") state[id] = value as number
      else if (!state.buttons.includes(id)) state.buttons.push(id)
    }
    for (const [a, b] of [
      ["dpad_left", "dpad_right"],
      ["dpad_up", "dpad_down"],
    ] as const) {
      if (state.buttons.includes(a) && state.buttons.includes(b))
        state.buttons = state.buttons.filter((id) => id !== a && id !== b)
    }
    for (const control of surface.querySelectorAll<HTMLElement>("[data-controller-control]")) {
      const id = control.dataset.controllerControl as GamepadControl
      const gesture = activeByControl.get(id)
      control.toggleAttribute(
        "data-pressed",
        state.buttons.includes(id as GamepadButton) ||
          (!!gesture && !GAMEPAD_BUTTONS.some((button) => button === id)),
      )
      const axis = id === "left_axis" || id === "right_axis"
      const value = gesture?.value ?? (axis ? [0, 0] : 0)
      if (axis) {
        const [x, y] = value as [number, number]
        control.style.setProperty("--stick-x", `${x * 42}%`)
        control.style.setProperty("--stick-y", `${y * 42}%`)
      }
      if (id === "left_trigger" || id === "right_trigger")
        control.style.setProperty("--pressure", String(value))
    }
    if (haptics) {
      const nextButtons = new Set(state.buttons)
      const leftPressed = state.left_trigger > 0
      const rightPressed = state.right_trigger > 0
      const newPress =
        state.buttons.some((button) => !previousButtons.has(button)) ||
        (leftPressed && !previousTriggers.left) ||
        (rightPressed && !previousTriggers.right)
      if (newPress) win.navigator?.vibrate?.(10)
      previousButtons = nextButtons
      previousTriggers = { left: leftPressed, right: rightPressed }
    }
    onState(state)
  }
  function reset() {
    rotation = [0, 0, 0]
    clearTimeout(motionExpiry)
    gestures.clear()
    publish()
  }
  function release(key: number | string) {
    if (gestures.delete(key)) publish()
  }
  function controlFor(event: Event): HTMLElement | null {
    const target = event.target as Element
    const control = target.closest<HTMLElement>("[data-controller-control]")
    if (!control || !surface.contains(control) || control.matches(":disabled")) return null
    if (!GAMEPAD_CONTROLS.includes(control.dataset.controllerControl as GamepadControl)) return null
    return control
  }
  function valueAt(
    rect: DOMRect,
    id: GamepadControl,
    event: PointerEvent,
    startX: number,
    startY: number,
  ): [number, number] | number | GamepadButton[] {
    if (id === "left_trigger" || id === "right_trigger")
      return triggerMode === "digital"
        ? 1
        : controllerTriggerValue(startY, event.clientY, triggerTravelPx)
    if (id === "dpad_group" || id === "face_group")
      return controllerGroupButtons(
        id,
        (event.clientX - rect.left) / rect.width,
        (event.clientY - rect.top) / rect.height,
        Math.max(0.22, event.width / rect.width / 2),
      )
    if (id !== "left_axis" && id !== "right_axis") return 1
    return controllerStickValue(startX, startY, event.clientX, event.clientY, rect.width / 2)
  }
  surface.addEventListener(
    "pointerdown",
    (event) => {
      const control =
        (event.target as Element).closest<HTMLElement>("[data-controller-group]") ??
        controlFor(event)
      if (
        !control ||
        !surface.contains(control) ||
        control.matches(":disabled") ||
        !GAMEPAD_CONTROLS.includes(control.dataset.controllerControl as GamepadControl) ||
        event.button !== 0 ||
        doc.hidden
      )
        return
      const id = control.dataset.controllerControl as GamepadControl
      event.preventDefault()
      event.stopPropagation()
      if (
        (id.endsWith("_axis") || id.endsWith("_trigger")) &&
        [...gestures.values()].some((g) => g.id === id)
      )
        return
      control.setPointerCapture(event.pointerId)
      const bounds = control.getBoundingClientRect()
      gestures.set(event.pointerId, {
        control,
        bounds,
        id,
        startX: event.clientX,
        startY: event.clientY,
        value: valueAt(bounds, id, event, event.clientX, event.clientY),
      })
      publish()
    },
    options,
  )
  surface.addEventListener(
    "pointermove",
    (event) => {
      const gesture = gestures.get(event.pointerId)
      if (!gesture) return
      event.preventDefault()
      const next = valueAt(gesture.bounds, gesture.id, event, gesture.startX, gesture.startY)
      if (gesture.id.endsWith("_group")) {
        const prev = gesture.value as GamepadButton[]
        const nextButtons = next as GamepadButton[]
        if (
          prev.length === nextButtons.length &&
          prev.every((button, index) => button === nextButtons[index])
        )
          return
        gesture.value = next
        publish()
      } else {
        gesture.value = next
        if (frame === undefined) frame = win.requestAnimationFrame(publish)
      }
    },
    options,
  )
  for (const type of ["pointerup", "pointercancel", "lostpointercapture"] as const)
    surface.addEventListener(type, (event) => release(event.pointerId), options)
  surface.addEventListener(
    "keydown",
    (event) => {
      const control = controlFor(event)
      if (!control || (event.key !== " " && event.key !== "Enter")) return
      event.preventDefault()
      if (event.repeat) return
      const id = control.dataset.controllerControl as GamepadControl
      if (id === "left_axis" || id === "right_axis" || id.endsWith("_group")) return
      gestures.set(`key:${id}`, {
        control,
        bounds: control.getBoundingClientRect(),
        id,
        startX: 0,
        startY: 0,
        value: 1,
      })
      publish()
    },
    options,
  )
  surface.addEventListener(
    "keyup",
    (event) => {
      if (event.key !== " " && event.key !== "Enter") return
      const control = controlFor(event)
      if (control) {
        event.preventDefault()
        release(`key:${control.dataset.controllerControl}`)
      }
    },
    options,
  )
  surface.addEventListener(
    "focusout",
    (event) => {
      const control = controlFor(event)
      if (control) release(`key:${control.dataset.controllerControl}`)
    },
    options,
  )
  function refreshBounds() {
    for (const gesture of gestures.values())
      gesture.bounds = gesture.control.getBoundingClientRect()
  }
  surface.addEventListener(
    "contextmenu",
    (event) => {
      if (controlFor(event)) event.preventDefault()
    },
    options,
  )
  if (gyro)
    win.addEventListener(
      "devicemotion",
      (event) => {
        if (doc.hidden || !doc.hasFocus() || !event.rotationRate) return
        const { alpha, beta, gamma } = event.rotationRate
        if (
          ![alpha, beta, gamma].every(
            (value) => typeof value === "number" && Number.isFinite(value),
          )
        )
          return
        const angle = win.screen?.orientation?.angle ?? 0
        rotation = orientGyroscope([alpha!, beta!, gamma!], angle).map((value) =>
          Math.max(-1600, Math.min(1600, value)),
        ) as [number, number, number]
        clearTimeout(motionExpiry)
        motionExpiry = setTimeout(() => {
          rotation = [0, 0, 0]
          publish()
        }, 250)
        if (frame === undefined) frame = win.requestAnimationFrame(publish)
      },
      options,
    )
  win.addEventListener("resize", refreshBounds, options)
  win.addEventListener("scroll", refreshBounds, { ...options, passive: true, capture: true })
  win.addEventListener("blur", reset, options)
  win.addEventListener("pagehide", reset, options)
  doc.addEventListener(
    "visibilitychange",
    () => {
      if (doc.hidden) reset()
    },
    options,
  )
  return {
    reset,
    refreshBounds,
    dispose() {
      if (disposed) return
      disposed = true
      abort.abort()
      reset()
    },
  }
}
