import {
  ArrowUp,
  ArrowDown,
  ArrowLeft,
  ArrowRight,
  ChevronDown,
  ChevronUp,
  X,
  Circle,
  Square,
  Triangle,
} from "lucide-react"
import {
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type CSSProperties,
  type PointerEvent as ReactPointerEvent,
} from "react"
import {
  attachControllerInput,
  controllerControlRect,
  createControllerSender,
  defaultControllerLayout,
  GAMEPAD_CONTROLS,
  type ControllerLayout,
  type ControllerOrientation,
  type ControllerProfile,
  type GamepadControl,
  type InputChannel,
} from "@kumori/web-stream-client"

const CONTROL_LABELS: Record<GamepadControl, string> = {
  south: "A",
  east: "B",
  west: "X",
  north: "Y",
  dpad_up: "Up",
  dpad_down: "Down",
  dpad_left: "Left",
  dpad_right: "Right",
  left_bumper: "LB",
  right_bumper: "RB",
  left_stick: "L3",
  right_stick: "R3",
  back: "Back",
  start: "Start",
  guide: "Guide",
  left_axis: "L",
  right_axis: "R",
  left_trigger: "LT",
  right_trigger: "RT",
}
const PLAYSTATION_LABELS = {
  ...CONTROL_LABELS,
  south: "Cross",
  east: "Circle",
  west: "Square",
  north: "Triangle",
  left_bumper: "L1",
  right_bumper: "R1",
  left_trigger: "L2",
  right_trigger: "R2",
  back: "Create",
  start: "Options",
  guide: "PS",
}
const CONTROL_ICONS = {
  dpad_up: ArrowUp,
  dpad_down: ArrowDown,
  dpad_left: ArrowLeft,
  dpad_right: ArrowRight,
}
const PLAYSTATION_ICONS = {
  ...CONTROL_ICONS,
  south: X,
  east: Circle,
  west: Square,
  north: Triangle,
}
const ACCESSIBLE_LABELS: Partial<Record<GamepadControl, string>> = {
  left_axis: "Left stick",
  right_axis: "Right stick",
  left_trigger: "Left trigger",
  right_trigger: "Right trigger",
  dpad_up: "D-pad up",
  dpad_down: "D-pad down",
  dpad_left: "D-pad left",
  dpad_right: "D-pad right",
}

export function ControllerOverlay({
  channel,
  profile = "xbox360",
  layout,
  editing,
  onSave,
  onCancel,
}: {
  channel: InputChannel
  profile?: ControllerProfile
  layout: ControllerLayout
  editing: boolean
  onSave: (layout: ControllerLayout) => void | Promise<void>
  onCancel: () => void
}) {
  const labels = profile === "dualsense" ? PLAYSTATION_LABELS : CONTROL_LABELS
  const icons = profile === "dualsense" ? PLAYSTATION_ICONS : CONTROL_ICONS
  const surface = useRef<HTMLDivElement>(null)
  const [area, setArea] = useState({ width: 0, height: 0 })
  const [draft, setDraft] = useState(() => structuredClone(layout))
  const [selected, setSelected] = useState<GamepadControl>("left_axis")
  const [collapsed, setCollapsed] = useState(false)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState("")
  const drag = useRef<{
    pointer: number
    id: GamepadControl
    x: number
    y: number
    centerX: number
    centerY: number
  } | null>(null)
  const orientation: ControllerOrientation = area.width > area.height ? "landscape" : "portrait"
  const activeLayout = editing ? draft : layout
  const placements = activeLayout[orientation]
  const placement = placements[selected]

  useLayoutEffect(() => {
    const element = surface.current!
    const measure = () => {
      const bounds = element.getBoundingClientRect()
      setArea({ width: bounds.width, height: bounds.height })
    }
    measure()
    const observer = new ResizeObserver(measure)
    observer.observe(element)
    return () => observer.disconnect()
  }, [])

  useEffect(() => {
    if (editing || !area.width) return
    const sender = createControllerSender(channel)
    const binding = attachControllerInput({ surface: surface.current!, onState: sender.update })
    const closed = () => binding.reset()
    const events = channel as InputChannel & Partial<EventTarget>
    events.addEventListener?.("close", closed)
    return () => {
      events.removeEventListener?.("close", closed)
      binding.dispose()
      sender.dispose()
    }
  }, [channel, profile, editing, layout, area.width, area.height])

  function changePlacement(change: Partial<typeof placement>) {
    setDraft((value) => ({
      ...value,
      [orientation]: {
        ...value[orientation],
        [selected]: { ...value[orientation][selected], ...change },
      },
    }))
  }
  function beginDrag(event: ReactPointerEvent<HTMLButtonElement>, id: GamepadControl) {
    if (!editing || saving || event.button !== 0) return
    event.preventDefault()
    setSelected(id)
    event.currentTarget.setPointerCapture(event.pointerId)
    const rect = controllerControlRect(placements[id], area.width, area.height)
    drag.current = {
      pointer: event.pointerId,
      id,
      x: event.clientX,
      y: event.clientY,
      centerX: rect.left + rect.size / 2,
      centerY: rect.top + rect.size / 2,
    }
  }
  function moveDrag(event: ReactPointerEvent<HTMLButtonElement>) {
    const initial = drag.current
    if (!initial || initial.pointer !== event.pointerId || saving) return
    const p = placements[initial.id]
    const x = Math.max(0, Math.min(1, (initial.centerX + event.clientX - initial.x) / area.width))
    const y = Math.max(
      0,
      Math.min(1, 1 - (initial.centerY + event.clientY - initial.y) / area.height),
    )
    setDraft((value) => ({
      ...value,
      [orientation]: {
        ...value[orientation],
        [initial.id]: { ...p, x: p.anchor === "right" ? 1 - x : x, y, offsetX: 0, offsetY: 0 },
      },
    }))
  }
  async function save() {
    setSaving(true)
    setError("")
    try {
      await onSave(draft)
      onCancel()
    } catch {
      setError("Could not save your layout. Your changes are still here; try Done again.")
    } finally {
      setSaving(false)
    }
  }

  return (
    <>
      <div
        ref={surface}
        className="touch-controller"
        data-editing={editing || undefined}
        data-orientation={orientation}
        aria-label={editing ? "Controller layout preview" : "Touch controller controls"}
        role="group"
        style={{ "--controller-opacity": activeLayout.opacity } as CSSProperties}
      >
        {area.width > 0 &&
          GAMEPAD_CONTROLS.map((id) => {
            const p = placements[id]
            if (p.hidden && !editing) return null
            const rect = controllerControlRect(p, area.width, area.height)
            const axis = id === "left_axis" || id === "right_axis"
            const Icon = icons[id as keyof typeof icons]
            let content = <span>{labels[id]}</span>
            if (Icon) content = <Icon size={20} aria-hidden="true" />
            if (axis)
              content = <span className="viewer-glass controller-stick-cap">{labels[id]}</span>
            return (
              <button
                key={id}
                type="button"
                className="viewer-glass controller-control"
                data-controller-control={id}
                data-axis={axis || undefined}
                data-wide-label={labels[id].length > 5 || undefined}
                data-trigger={id.endsWith("_trigger") || undefined}
                data-selected={(editing && selected === id) || undefined}
                data-hidden={p.hidden || undefined}
                aria-label={ACCESSIBLE_LABELS[id] ?? labels[id]}
                disabled={saving}
                style={{ left: rect.left, top: rect.top, width: rect.size, height: rect.size }}
                onPointerDown={(event) => beginDrag(event, id)}
                onPointerMove={moveDrag}
                onPointerUp={() => {
                  drag.current = null
                }}
                onPointerCancel={() => {
                  drag.current = null
                }}
                onLostPointerCapture={() => {
                  drag.current = null
                }}
                onClick={() => {
                  if (editing) setSelected(id)
                }}
              >
                {content}
              </button>
            )
          })}
      </div>
      {editing && (
        <section
          className="controller-editor"
          aria-label="Customize controller layout"
          aria-busy={saving}
        >
          <div className="controller-editor-heading">
            <strong>Customize controller</strong>
            <span>{orientation === "portrait" ? "Portrait" : "Landscape"} layout</span>
            <button
              type="button"
              className="controller-editor-toggle"
              aria-label={collapsed ? "Expand editor" : "Collapse editor"}
              aria-expanded={!collapsed}
              onClick={() => setCollapsed((value) => !value)}
            >
              {collapsed ? (
                <ChevronDown size={18} aria-hidden="true" />
              ) : (
                <ChevronUp size={18} aria-hidden="true" />
              )}
            </button>
          </div>
          {!collapsed && (
            <>
              <p>Drag a control to move it. Rotate to edit the other layout.</p>
              <fieldset disabled={saving}>
                <label>
                  Control
                  <select
                    aria-label="Control"
                    value={selected}
                    onChange={(event) => setSelected(event.target.value as GamepadControl)}
                  >
                    {GAMEPAD_CONTROLS.map((id) => (
                      <option key={id} value={id}>
                        {ACCESSIBLE_LABELS[id] ?? labels[id]}
                      </option>
                    ))}
                  </select>
                </label>
                <label>
                  Size
                  <input
                    aria-label="Control size"
                    type="range"
                    min="44"
                    max="140"
                    value={placement.size}
                    onChange={(event) => changePlacement({ size: Number(event.target.value) })}
                  />
                </label>
                <label>
                  Horizontal
                  <input
                    aria-label="Horizontal position"
                    type="range"
                    min="0"
                    max="1"
                    step="0.01"
                    value={placement.x}
                    onChange={(event) => changePlacement({ x: Number(event.target.value) })}
                  />
                </label>
                <label>
                  From bottom
                  <input
                    aria-label="Vertical position"
                    type="range"
                    min="0"
                    max="1"
                    step="0.01"
                    value={placement.y}
                    onChange={(event) => changePlacement({ y: Number(event.target.value) })}
                  />
                </label>
                <label className="controller-editor-check">
                  <input
                    type="checkbox"
                    checked={!placement.hidden}
                    onChange={(event) => changePlacement({ hidden: !event.target.checked })}
                  />
                  Visible
                </label>
                <label>
                  Opacity
                  <input
                    aria-label="Controller opacity"
                    type="range"
                    min="0.25"
                    max="1"
                    step="0.05"
                    value={draft.opacity}
                    onChange={(event) =>
                      setDraft((value) => ({ ...value, opacity: Number(event.target.value) }))
                    }
                  />
                </label>
              </fieldset>
            </>
          )}
          {error && <p role="alert">{error}</p>}
          <div className="controller-editor-actions">
            <button
              type="button"
              disabled={saving}
              onClick={() =>
                setDraft((value) => ({
                  ...value,
                  [orientation]: defaultControllerLayout()[orientation],
                }))
              }
            >
              Reset this layout
            </button>
            <button type="button" disabled={saving} onClick={onCancel}>
              Cancel
            </button>
            <button
              type="button"
              className="controller-editor-done"
              disabled={saving}
              onClick={() => void save()}
            >
              {saving ? "Saving…" : "Done"}
            </button>
          </div>
        </section>
      )}
    </>
  )
}
