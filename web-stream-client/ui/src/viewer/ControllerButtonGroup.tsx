import type { CSSProperties, PointerEventHandler, ReactNode } from "react"
import type { GamepadButton } from "@kumori/web-stream-client"

/** A continuous touch surface around separately rendered, accessible buttons. */
export function ControllerButtonGroup({
  id,
  rect,
  hidden,
  renderButton,
  onPointerDown,
  onPointerMove,
  onPointerEnd,
}: {
  id: "dpad_group" | "face_group"
  rect: { left: number; top: number; size: number }
  hidden: (id: GamepadButton) => boolean
  renderButton: (id: GamepadButton, rect: { left: number; top: number; size: number }) => ReactNode
  onPointerDown: PointerEventHandler<HTMLDivElement>
  onPointerMove: PointerEventHandler<HTMLDivElement>
  onPointerEnd: PointerEventHandler<HTMLDivElement>
}) {
  const buttons: GamepadButton[] =
    id === "dpad_group"
      ? ["dpad_up", "dpad_right", "dpad_down", "dpad_left"]
      : ["north", "east", "south", "west"]
  const size = rect.size * 0.32
  const centers = [
    [0.5, 0.16],
    [0.84, 0.5],
    [0.5, 0.84],
    [0.16, 0.5],
  ]
  return (
    <div
      className="controller-button-group"
      role="group"
      aria-label={id === "dpad_group" ? "D-pad" : "Face buttons"}
      data-controller-control={id}
      data-controller-group={id}
      style={
        { left: rect.left, top: rect.top, width: rect.size, height: rect.size } as CSSProperties
      }
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={onPointerEnd}
      onPointerCancel={onPointerEnd}
      onLostPointerCapture={onPointerEnd}
    >
      {buttons.map((button, index) =>
        hidden(button)
          ? null
          : renderButton(button, {
              left: centers[index][0] * rect.size - size / 2,
              top: centers[index][1] * rect.size - size / 2,
              size,
            }),
      )}
    </div>
  )
}
