import { Spinner } from "@kumori/ui"
import { ControllerButtonGroup } from "./ControllerButtonGroup"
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
  dpad_group: "D-pad group",
  face_group: "Face button group",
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
  gyro = false,
  haptics = false,
  paused = false,
  controlsVisible = true,
  profile = "xbox360",
  layout,
  editing,
  onSave,
  onCancel,
}: {
  controlsVisible?: boolean
  gyro?: boolean
  haptics?: boolean
  paused?: boolean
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
  const bindingRef = useRef<ReturnType<typeof attachControllerInput> | null>(null)
  const [area, setArea] = useState({ width: 0, height: 0 })
  const [draft, setDraft] = useState(() => structuredClone(layout))
  const [undoReset, setUndoReset] = useState<{
    orientation: ControllerOrientation
    placements: ControllerLayout[ControllerOrientation]
  } | null>(null)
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
    if (editing || paused) return
    const sender = createControllerSender(channel)
    const binding = attachControllerInput({
      surface: surface.current!,
      onState: sender.update,
      triggerMode: layout.triggerMode,
      triggerTravelPx: layout.triggerTravelPx,
      gyro: gyro && profile === "dualsense",
      haptics,
    })
    bindingRef.current = binding
    const closed = () => binding.reset()
    const events = channel as InputChannel & Partial<EventTarget>
    events.addEventListener?.("close", closed)
    return () => {
      events.removeEventListener?.("close", closed)
      bindingRef.current = null
      binding.dispose()
      sender.dispose()
    }
  }, [channel, profile, gyro, haptics, paused, editing, layout.triggerMode, layout.triggerTravelPx])

  const previousOrientation = useRef(orientation)
  useEffect(() => {
    if (previousOrientation.current !== orientation) {
      previousOrientation.current = orientation
      bindingRef.current?.reset()
    }
  }, [orientation])

  useEffect(() => {
    if (!controlsVisible) bindingRef.current?.reset()
  }, [controlsVisible])

  useLayoutEffect(() => {
    bindingRef.current?.refreshBounds()
  }, [area.width, area.height])

  function changePlacement(change: Partial<typeof placement>) {
    setUndoReset(null)
    setDraft((value) => ({
      ...value,
      [orientation]: {
        ...value[orientation],
        [selected]: { ...value[orientation][selected], ...change },
      },
    }))
  }
  function beginDrag(event: ReactPointerEvent<HTMLElement>, id: GamepadControl) {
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
  function moveDrag(event: ReactPointerEvent<HTMLElement>) {
    const initial = drag.current
    if (!initial || initial.pointer !== event.pointerId || saving) return
    const p = placements[initial.id]
    const snap = (value: number, limit: number) => {
      if (!draft.grid.enabled) return value
      const half = Math.min(p.size, area.width, area.height) / 2
      const min = Math.ceil(half / draft.grid.size) * draft.grid.size
      const max = Math.floor((limit - half) / draft.grid.size) * draft.grid.size
      if (max < min) return limit / 2
      return Math.max(min, Math.min(max, Math.round(value / draft.grid.size) * draft.grid.size))
    }
    const x = Math.max(
      0,
      Math.min(1, snap(initial.centerX + event.clientX - initial.x, area.width) / area.width),
    )
    const y = Math.max(
      0,
      Math.min(1, 1 - snap(initial.centerY + event.clientY - initial.y, area.height) / area.height),
    )
    setUndoReset(null)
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

  function renderButton(
    id: GamepadControl,
    rect: { left: number; top: number; size: number },
    grouped = false,
  ) {
    const p = placements[id]
    const axis = id === "left_axis" || id === "right_axis"
    const Icon = icons[id as keyof typeof icons]
    let content = <span>{labels[id]}</span>
    if (Icon) content = <Icon size={20} aria-hidden="true" />
    if (axis) content = <span className="viewer-glass controller-stick-cap">{labels[id]}</span>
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
        disabled={saving || paused}
        style={{ left: rect.left, top: rect.top, width: rect.size, height: rect.size }}
        onPointerDown={(event) => {
          if (!grouped) beginDrag(event, id)
        }}
        onPointerMove={grouped ? undefined : moveDrag}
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
          if (editing && !grouped) setSelected(id)
        }}
      >
        {content}
      </button>
    )
  }

  const horizontal = placement.anchor === "right" ? 1 - placement.x : placement.x
  const canUndoReset = undoReset?.orientation === orientation
  const selectedInGroup =
    (selected.startsWith("dpad_") && selected !== "dpad_group" && !placements.dpad_group.hidden) ||
    (["south", "east", "west", "north"].includes(selected) && !placements.face_group.hidden)

  return (
    <>
      <div
        ref={surface}
        className="touch-controller"
        aria-hidden={!controlsVisible || undefined}
        data-editing={editing || undefined}
        data-paused={paused || undefined}
        data-profile={profile}
        data-orientation={orientation}
        data-grid={(editing && draft.grid.enabled) || undefined}
        aria-label={editing ? "Controller layout preview" : "Touch controller controls"}
        role="group"
        style={
          {
            visibility: controlsVisible ? "visible" : "hidden",
            "--controller-opacity": activeLayout.opacity,
            "--controller-grid-size": `${draft.grid.size}px`,
          } as CSSProperties
        }
      >
        {area.width > 0 &&
          GAMEPAD_CONTROLS.map((id) => {
            const p = placements[id]
            const group = id === "dpad_group" || id === "face_group"
            if (p.hidden && (!editing || (group && selected !== id))) return null
            const inDpad = id.startsWith("dpad_") && id !== "dpad_group"
            const inFace = ["south", "east", "west", "north"].includes(id)
            if (
              (inDpad &&
                (!placements.dpad_group.hidden || (editing && selected === "dpad_group"))) ||
              (inFace && (!placements.face_group.hidden || (editing && selected === "face_group")))
            )
              return null
            const rect = controllerControlRect(p, area.width, area.height)
            if (id === "dpad_group" || id === "face_group")
              return (
                <ControllerButtonGroup
                  key={id}
                  id={id}
                  rect={rect}
                  hidden={(button) => placements[button].hidden && !editing}
                  renderButton={(button, bounds) => renderButton(button, bounds, true)}
                  onPointerDown={(event) => beginDrag(event, id)}
                  onPointerMove={moveDrag}
                  onPointerEnd={() => {
                    drag.current = null
                  }}
                />
              )
            return renderButton(id, rect)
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
              <p>Drag a control or group to move it. Rotate to edit the other layout.</p>
              <p>
                Enable a button group to move and resize its buttons together. Disable it to
                position buttons individually. Shorter trigger travel is more sensitive.
              </p>
              <fieldset disabled={saving}>
                <label className="controller-editor-check">
                  <input
                    type="checkbox"
                    checked={draft.grid.enabled}
                    onChange={(event) =>
                      setDraft((value) => ({
                        ...value,
                        grid: { ...value.grid, enabled: event.target.checked },
                      }))
                    }
                  />
                  Snap to grid
                </label>
                <label>
                  <span>Grid spacing: {draft.grid.size} px</span>
                  <input
                    aria-label="Grid spacing (px)"
                    type="range"
                    min="8"
                    max="64"
                    value={draft.grid.size}
                    onChange={(event) =>
                      setDraft((value) => ({
                        ...value,
                        grid: {
                          ...value.grid,
                          size: Math.max(8, Math.min(64, Number(event.target.value))),
                        },
                      }))
                    }
                  />
                </label>
                <label className="controller-editor-check">
                  <input
                    type="checkbox"
                    checked={draft.triggerMode === "analog"}
                    onChange={(event) =>
                      setDraft((value) => ({
                        ...value,
                        triggerMode: event.target.checked ? "analog" : "digital",
                      }))
                    }
                  />
                  Analog triggers
                </label>
                <label>
                  <span>Trigger travel: {draft.triggerTravelPx} px</span>
                  <input
                    aria-label="Trigger travel (px)"
                    type="range"
                    min="24"
                    max="400"
                    disabled={draft.triggerMode !== "analog"}
                    value={draft.triggerTravelPx}
                    onChange={(event) =>
                      setDraft((value) => ({
                        ...value,
                        triggerTravelPx: Math.max(24, Math.min(400, Number(event.target.value))),
                      }))
                    }
                  />
                </label>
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
                  <span>Size: {placement.size} px</span>
                  <input
                    aria-label="Control size"
                    type="range"
                    min={selected.endsWith("_group") ? 140 : 44}
                    max={selected.endsWith("_group") ? 240 : 140}
                    disabled={selectedInGroup}
                    value={placement.size}
                    onChange={(event) => changePlacement({ size: Number(event.target.value) })}
                  />
                </label>
                <label>
                  <span>Horizontal: {Math.round(horizontal * 100)}%</span>
                  <input
                    aria-label="Horizontal position"
                    type="range"
                    min="0"
                    max="1"
                    step="0.01"
                    disabled={selectedInGroup}
                    value={Number(horizontal.toFixed(2))}
                    onChange={(event) => {
                      const next = Number(event.target.value)
                      changePlacement({
                        x: placement.anchor === "right" ? 1 - next : next,
                        offsetX: 0,
                      })
                    }}
                  />
                </label>
                <label>
                  <span>From bottom: {Math.round(placement.y * 100)}%</span>
                  <input
                    aria-label="Vertical position"
                    type="range"
                    min="0"
                    max="1"
                    step="0.01"
                    disabled={selectedInGroup}
                    value={placement.y}
                    onChange={(event) =>
                      changePlacement({ y: Number(event.target.value), offsetY: 0 })
                    }
                  />
                </label>
                <label className="controller-editor-check">
                  <input
                    type="checkbox"
                    checked={!placement.hidden}
                    onChange={(event) => changePlacement({ hidden: !event.target.checked })}
                  />
                  {selected.endsWith("_group") ? "Group buttons" : "Visible"}
                </label>
                <label>
                  <span>Opacity: {Math.round(draft.opacity * 100)}%</span>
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
            {canUndoReset ? (
              <button
                type="button"
                disabled={saving}
                onClick={() => {
                  const previous = undoReset.placements
                  setUndoReset(null)
                  setDraft((value) => ({ ...value, [orientation]: previous }))
                }}
              >
                Undo reset
              </button>
            ) : (
              <button
                type="button"
                disabled={saving}
                onClick={() => {
                  setUndoReset({ orientation, placements: structuredClone(draft[orientation]) })
                  setDraft((value) => ({
                    ...value,
                    [orientation]: defaultControllerLayout()[orientation],
                  }))
                }}
              >
                Reset this layout
              </button>
            )}
            <button type="button" disabled={saving} onClick={onCancel}>
              Cancel
            </button>
            <button
              type="button"
              className="controller-editor-done"
              aria-busy={saving || undefined}
              style={{ position: "relative" }}
              disabled={saving}
              onClick={() => void save()}
            >
              <span style={{ visibility: saving ? "hidden" : undefined }}>Done</span>
              {saving && (
                <span
                  style={{ position: "absolute", inset: 0, display: "grid", placeItems: "center" }}
                >
                  <Spinner />
                </span>
              )}
            </button>
          </div>
        </section>
      )}
    </>
  )
}
