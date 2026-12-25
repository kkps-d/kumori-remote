/** Controller coordinates match the virtual-gamepad API: positive Y points down. */
export const GAMEPAD_BUTTONS = [
  "south",
  "east",
  "west",
  "north",
  "dpad_up",
  "dpad_down",
  "dpad_left",
  "dpad_right",
  "left_bumper",
  "right_bumper",
  "left_stick",
  "right_stick",
  "back",
  "start",
  "guide",
] as const
export type GamepadButton = (typeof GAMEPAD_BUTTONS)[number]
export type GamepadControl =
  | GamepadButton
  | "dpad_group"
  | "face_group"
  | "left_axis"
  | "right_axis"
  | "left_trigger"
  | "right_trigger"
export interface ControllerState {
  buttons: GamepadButton[]
  left_stick: [number, number]
  right_stick: [number, number]
  left_trigger: number
  gyroscope?: [number, number, number]
  right_trigger: number
}
export function neutralControllerState(): ControllerState {
  return { buttons: [], left_stick: [0, 0], right_stick: [0, 0], left_trigger: 0, right_trigger: 0 }
}
export type ControllerProfile = "xbox360" | "dualsense"
export type ControllerVisibility = "auto" | "show" | "hide"
export type ControllerOrientation = "portrait" | "landscape"
export type TriggerMode = "analog" | "digital"
export interface ControllerPlacement {
  anchor: "left" | "right"
  /** Distance from the anchored horizontal edge, as a fraction of the usable area. */
  x: number
  /** Distance from the bottom, as a fraction of the usable area. */
  y: number
  /** CSS pixel offsets keep button clusters together across phone and tablet sizes. */
  offsetX: number
  offsetY: number
  /** Preferred CSS pixels; rendering bounds this to the available area. */
  size: number
  hidden: boolean
}
export interface ControllerLayout {
  version: 2
  grid: { enabled: boolean; size: number }
  triggerMode: TriggerMode
  triggerTravelPx: number
  opacity: number
  portrait: Record<GamepadControl, ControllerPlacement>
  landscape: Record<GamepadControl, ControllerPlacement>
}
export const GAMEPAD_CONTROLS: readonly GamepadControl[] = [
  ...GAMEPAD_BUTTONS,
  "dpad_group",
  "face_group",
  "left_axis",
  "right_axis",
  "left_trigger",
  "right_trigger",
]

export function defaultControllerLayout(): ControllerLayout {
  function arrangement(portrait: boolean): Record<GamepadControl, ControllerPlacement> {
    const controls = {} as Record<GamepadControl, ControllerPlacement>
    const place = (
      id: GamepadControl,
      anchor: "left" | "right",
      x: number,
      y: number,
      size = 44,
    ) => {
      controls[id] = { anchor, x, y, offsetX: 0, offsetY: 0, size, hidden: false }
    }
    const clusterX = portrait ? 0.19 : 0.13
    const clusterY = portrait ? 0.27 : 0.42
    for (const [id, anchor, offsetX, offsetY] of [
      ["south", "right", 0, 48],
      ["north", "right", 0, -48],
      ["west", "right", -48, 0],
      ["east", "right", 48, 0],
      ["dpad_up", "left", 0, -48],
      ["dpad_down", "left", 0, 48],
      ["dpad_left", "left", -48, 0],
      ["dpad_right", "left", 48, 0],
    ] as const) {
      place(id, anchor, clusterX, clusterY)
      controls[id].offsetX = offsetX
      controls[id].offsetY = offsetY
    }
    place("dpad_group", "left", clusterX, clusterY, 140)
    place("face_group", "right", clusterX, clusterY, 140)
    place("left_axis", "left", portrait ? 0.18 : 0.31, 0.1, 88)
    place("right_axis", "right", portrait ? 0.18 : 0.31, 0.1, 88)
    place("left_stick", "left", portrait ? 0.37 : 0.43, 0.08)
    place("right_stick", "right", portrait ? 0.37 : 0.43, 0.08)
    place("left_bumper", "left", 0.08, portrait ? 0.49 : 0.78)
    place("right_bumper", "right", 0.08, portrait ? 0.49 : 0.78)
    place("left_trigger", "left", portrait ? 0.3 : 0.22, portrait ? 0.49 : 0.78, 56)
    place("right_trigger", "right", portrait ? 0.3 : 0.22, portrait ? 0.49 : 0.78, 56)
    place("back", "left", 0.42, portrait ? 0.38 : 0.48)
    place("start", "right", 0.42, portrait ? 0.38 : 0.48)
    place("guide", "left", 0.5, portrait ? 0.48 : 0.72)
    return controls
  }
  return {
    version: 2,
    grid: { enabled: false, size: 16 },
    triggerMode: "analog",
    triggerTravelPx: 120,
    opacity: 0.75,
    portrait: arrangement(true),
    landscape: arrangement(false),
  }
}

/** Reject unknown versions and malformed values instead of silently corrupting a saved layout. */
export function parseControllerLayout(value: unknown): ControllerLayout | null {
  if (!value || typeof value !== "object") return null
  let raw: Omit<ControllerLayout, "version"> & { version: number }
  try {
    raw = structuredClone(value) as typeof raw
  } catch {
    return null
  }
  if (raw.version === 1) {
    if (Object.keys(raw).sort().join(",") !== "landscape,opacity,portrait,version") return null
    const defaults = defaultControllerLayout()
    for (const orientation of ["portrait", "landscape"] as const) {
      if (!raw[orientation] || typeof raw[orientation] !== "object") return null
      if (
        Object.keys(raw[orientation]).length !== GAMEPAD_CONTROLS.length - 2 ||
        Object.hasOwn(raw[orientation], "dpad_group") ||
        Object.hasOwn(raw[orientation], "face_group")
      )
        return null
      for (const id of ["dpad_group", "face_group"] as const)
        raw[orientation][id] = { ...defaults[orientation][id], hidden: false }
    }
    Object.assign(raw, {
      version: 2,
      grid: defaults.grid,
      triggerMode: defaults.triggerMode,
      triggerTravelPx: defaults.triggerTravelPx,
    })
  } else if (raw.version === 2 && !Object.hasOwn(raw, "triggerMode")) {
    raw.triggerMode = "analog"
  }
  const layout = raw as ControllerLayout
  if (
    Object.keys(layout).sort().join(",") !==
    "grid,landscape,opacity,portrait,triggerMode,triggerTravelPx,version"
  )
    return null
  if (
    layout.version !== 2 ||
    (layout.triggerMode !== "analog" && layout.triggerMode !== "digital") ||
    !inRange(layout.opacity, 0.25, 1) ||
    !inRange(layout.triggerTravelPx, 24, 400)
  )
    return null
  if (
    !layout.grid ||
    Object.keys(layout.grid).sort().join(",") !== "enabled,size" ||
    typeof layout.grid.enabled !== "boolean" ||
    !inRange(layout.grid.size, 8, 64)
  )
    return null
  for (const orientation of ["portrait", "landscape"] as const) {
    const controls = layout[orientation]
    if (!controls || typeof controls !== "object") return null
    for (const id of GAMEPAD_CONTROLS) {
      const p = controls[id]
      if (
        !p ||
        Object.keys(p).sort().join(",") !== "anchor,hidden,offsetX,offsetY,size,x,y" ||
        !["left", "right"].includes(p.anchor) ||
        !inRange(p.x, 0, 1) ||
        !inRange(p.y, 0, 1) ||
        !inRange(p.offsetX, -200, 200) ||
        !inRange(p.offsetY, -200, 200) ||
        !inRange(p.size, id.endsWith("_group") ? 140 : 44, id.endsWith("_group") ? 240 : 140) ||
        typeof p.hidden !== "boolean"
      )
        return null
    }
    if (Object.keys(controls).length !== GAMEPAD_CONTROLS.length) return null
  }
  return structuredClone(layout)
}
function inRange(value: number, min: number, max: number) {
  return Number.isFinite(value) && value >= min && value <= max
}
export function controllerVisible(
  preference: ControllerVisibility,
  coarsePointer: boolean,
  canHover: boolean,
): boolean {
  if (preference === "show") return true
  if (preference === "hide") return false
  return coarsePointer && !canHover
}

/** Resolve without changing the saved placement when a window is resized. */
export function controllerControlRect(p: ControllerPlacement, width: number, height: number) {
  const size = Math.min(p.size, width, height)
  const centerX = (p.anchor === "right" ? width * (1 - p.x) : width * p.x) + p.offsetX
  return {
    left: Math.max(0, Math.min(width - size, centerX - size / 2)),
    top: Math.max(0, Math.min(height - size, height * (1 - p.y) + p.offsetY - size / 2)),
    size,
  }
}

export function controllerGroupButtons(
  group: "dpad_group" | "face_group",
  x: number,
  y: number,
  contactRadius = 0.22,
): GamepadButton[] {
  if (x < 0 || x > 1 || y < 0 || y > 1) return []
  if (group === "dpad_group") {
    const dx = x - 0.5
    const dy = y - 0.5
    if (Math.hypot(dx, dy) < 0.12) return []
    const buttons: GamepadButton[] = []
    if (Math.abs(dx) > Math.abs(dy) * Math.tan(Math.PI / 8))
      buttons.push(dx > 0 ? "dpad_right" : "dpad_left")
    if (Math.abs(dy) > Math.abs(dx) * Math.tan(Math.PI / 8))
      buttons.push(dy > 0 ? "dpad_down" : "dpad_up")
    return buttons
  }
  if (Math.hypot(x - 0.5, y - 0.5) < 0.12) return []
  return (
    [
      ["north", 0.5, 0.16],
      ["east", 0.84, 0.5],
      ["south", 0.5, 0.84],
      ["west", 0.16, 0.5],
    ] as const
  )
    .filter(([, cx, cy]) => Math.hypot(x - cx, y - cy) <= 0.16 + contactRadius)
    .map(([button]) => button)
}

export function controllerTriggerValue(startY: number, currentY: number, travelPx: number): number {
  return Math.max(0, Math.min(1, (currentY - startY) / travelPx))
}

export function controllerStickValue(
  startX: number,
  startY: number,
  currentX: number,
  currentY: number,
  radius: number,
  deadzone = 0.08,
): [number, number] {
  if (!Number.isFinite(radius) || radius <= 0) return [0, 0]
  const x = (currentX - startX) / radius
  const y = (currentY - startY) / radius
  const distance = Math.hypot(x, y)
  if (distance <= deadzone) return [0, 0]
  const clamped = Math.min(1, distance)
  const magnitude = (clamped - deadzone) / (1 - deadzone)
  const scale = magnitude / distance
  return [x * scale, y * scale]
}

export function orientGyroscope(
  rotation: [number, number, number],
  angle: number,
): [number, number, number] {
  const [alpha, beta, gamma] = rotation
  const clean = (value: number) => (value === 0 ? 0 : value)
  const normalized = (((Math.round(angle / 90) * 90) % 360) + 360) % 360
  if (normalized === 90) return [clean(alpha), clean(-gamma), clean(beta)]
  if (normalized === 180) return [clean(alpha), clean(-beta), clean(-gamma)]
  if (normalized === 270) return [clean(alpha), clean(gamma), clean(-beta)]
  return [clean(alpha), clean(beta), clean(gamma)]
}
