import {
  GAMEPAD_BUTTONS,
  GAMEPAD_CONTROLS,
  neutralControllerState,
  type ControllerState,
  type GamepadControl,
} from "./gamepad.ts"

export interface ControllerInputOptions {
  surface: HTMLElement
  onState: (state: ControllerState) => void
}

/** Binds any DOM controls marked with data-controller-control. It owns no transport or markup. */
export function attachControllerInput({ surface, onState }: ControllerInputOptions) {
  const gestures = new Map<
    number | string,
    { control: HTMLElement; bounds: DOMRect; id: GamepadControl; value: [number, number] | number }
  >()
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
    for (const { id, value } of gestures.values()) {
      if (id === "left_axis") state.left_stick = value as [number, number]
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
      const gesture = [...gestures.values()].find((g) => g.id === id)
      control.toggleAttribute("data-pressed", !!gesture)
      const axis = id === "left_axis" || id === "right_axis"
      const value = gesture?.value ?? (axis ? [0, 0] : 0)
      if (axis) {
        const [x, y] = value as [number, number]
        control.style.setProperty("--stick-x", `${x * 28}%`)
        control.style.setProperty("--stick-y", `${y * 28}%`)
      }
      if (id === "left_trigger" || id === "right_trigger")
        control.style.setProperty("--pressure", String(value))
    }
    onState(state)
  }
  function reset() {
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
  ): [number, number] | number {
    if (id === "left_trigger" || id === "right_trigger")
      return Math.max(0, Math.min(1, 1 - (event.clientY - rect.top) / rect.height))
    if (id !== "left_axis" && id !== "right_axis") return 1
    const x = (event.clientX - rect.left - rect.width / 2) / (rect.width / 2)
    const y = (event.clientY - rect.top - rect.height / 2) / (rect.height / 2)
    const scale = Math.max(1, Math.hypot(x, y))
    return [x / scale, y / scale]
  }
  surface.addEventListener(
    "pointerdown",
    (event) => {
      const control = controlFor(event)
      if (!control || event.button !== 0 || doc.hidden) return
      const id = control.dataset.controllerControl as GamepadControl
      event.preventDefault()
      event.stopPropagation()
      if (
        !GAMEPAD_BUTTONS.some((button) => button === id) &&
        [...gestures.values()].some((g) => g.id === id)
      )
        return
      control.setPointerCapture(event.pointerId)
      const bounds = control.getBoundingClientRect()
      gestures.set(event.pointerId, { control, bounds, id, value: valueAt(bounds, id, event) })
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
      gesture.value = valueAt(gesture.bounds, gesture.id, event)
      if (frame === undefined) frame = win.requestAnimationFrame(publish)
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
      if (id === "left_axis" || id === "right_axis") return
      gestures.set(`key:${id}`, { control, bounds: control.getBoundingClientRect(), id, value: 1 })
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
    dispose() {
      if (disposed) return
      disposed = true
      abort.abort()
      reset()
    },
  }
}
