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
  | "left_axis"
  | "right_axis"
  | "left_trigger"
  | "right_trigger"
export interface ControllerState {
  buttons: GamepadButton[]
  left_stick: [number, number]
  right_stick: [number, number]
  left_trigger: number
  right_trigger: number
}
export function neutralControllerState(): ControllerState {
  return { buttons: [], left_stick: [0, 0], right_stick: [0, 0], left_trigger: 0, right_trigger: 0 }
}
export type ControllerProfile = "xbox360" | "dualsense"
export type ControllerVisibility = "auto" | "show" | "hide"
export type ControllerOrientation = "portrait" | "landscape"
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
  version: 1
  opacity: number
  portrait: Record<GamepadControl, ControllerPlacement>
  landscape: Record<GamepadControl, ControllerPlacement>
}
export const GAMEPAD_CONTROLS: readonly GamepadControl[] = [
  ...GAMEPAD_BUTTONS,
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
  return { version: 1, opacity: 0.75, portrait: arrangement(true), landscape: arrangement(false) }
}

/** Reject unknown versions and malformed values instead of silently corrupting a saved layout. */
export function parseControllerLayout(value: unknown): ControllerLayout | null {
  if (!value || typeof value !== "object") return null
  const layout = value as ControllerLayout
  if (Object.keys(layout).sort().join(",") !== "landscape,opacity,portrait,version") return null
  if (layout.version !== 1 || !inRange(layout.opacity, 0.25, 1)) return null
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
        !inRange(p.size, 44, 140) ||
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
