import {
  Button,
  PortalContainerProvider,
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
} from "@kumori/ui"
import {
  controllerVisible,
  defaultControllerLayout,
  LEAVE_SHORTCUT,
  type ControllerLayout,
  type ControllerVisibility,
  type StreamClientState,
} from "@kumori/web-stream-client"
import {
  ChevronDown,
  ChevronUp,
  LoaderCircle,
  LogOut,
  Maximize,
  Minimize,
  RefreshCw,
  Unplug,
} from "lucide-react"
import { useCallback, useEffect, useRef, useState } from "react"
import { flushSync } from "react-dom"
import {
  useGamingMouse,
  useInputSettings,
  useIsFullscreen,
  useRemoteInput,
  useStatsMode,
  useStreamPlayback,
  useStreamSettings,
} from "./hooks"
import { ControllerMenu } from "./ControllerMenu"
import { ControllerOverlay } from "./ControllerOverlay"
import "./controller.css"
import { InputMenu } from "./InputMenu"
import { StatsHud } from "./StatsHud"
import { StatsMenu } from "./StatsMenu"
import { StreamSettingsMenu } from "./StreamSettingsMenu"
import { VolumeMenu } from "./VolumeMenu"

import type { RefObject } from "react"
import { ShortcutsMenu } from "./ShortcutsMenu"
const HANDLE_FADE_DELAY_MS = 2000
export interface StreamViewerProps {
  state: StreamClientState
  mode: "simple" | "full"
  title: string
  onDisconnect: () => void
  onReconnect: () => void
  onClose: () => void
  canReconnectSession?: boolean
  closeLabel?: string
  connectionNotice?: string
  videoRef?: RefObject<HTMLVideoElement | null>
  controllerLayout?: ControllerLayout
  onControllerLayoutChange?: (layout: ControllerLayout) => void | Promise<void>
  controllerVisibility?: ControllerVisibility
  onControllerVisibilityChange?: (visibility: ControllerVisibility) => void
  controllerLayoutLoading?: boolean
  controllerLayoutError?: string
}
export function StreamViewer({
  state,
  mode,
  title,
  onDisconnect,
  onReconnect,
  onClose,
  canReconnectSession = true,
  closeLabel = "Close",
  connectionNotice = "",
  videoRef,
  controllerLayout,
  onControllerLayoutChange,
  controllerVisibility,
  onControllerVisibilityChange,
  controllerLayoutLoading = false,
  controllerLayoutError = "",
}: StreamViewerProps) {
  const [fallbackLayout, setFallbackLayout] = useState(defaultControllerLayout)
  const [fallbackVisibility, setFallbackVisibility] = useState<ControllerVisibility>("auto")
  const [editingController, setEditingController] = useState(false)
  const [automaticController, setAutomaticController] = useState(() =>
    controllerVisible(
      "auto",
      matchMedia("(pointer: coarse)").matches,
      matchMedia("(hover: hover)").matches,
    ),
  )
  const actualVisibility = controllerVisibility ?? fallbackVisibility
  useEffect(() => {
    const coarse = matchMedia("(pointer: coarse)")
    const hover = matchMedia("(hover: hover)")
    const update = () =>
      setAutomaticController(controllerVisible("auto", coarse.matches, hover.matches))
    coarse.addEventListener("change", update)
    hover.addEventListener("change", update)
    return () => {
      coarse.removeEventListener("change", update)
      hover.removeEventListener("change", update)
    }
  }, [])
  const simpleMode = mode === "simple"
  const connection = "connection" in state ? state.connection : undefined
  const connected = state.status === "connected"
  const viewerRef = useRef<HTMLElement>(null)
  const portalContainer = useRef<HTMLDivElement>(null)
  const stage = useRef<HTMLDivElement>(null)
  const localVideo = useRef<HTMLVideoElement>(null)
  const video = videoRef ?? localVideo
  const controls = useRef<HTMLButtonElement>(null)
  const settings = useStreamSettings(connection, simpleMode)
  const audio = useStreamPlayback(video, connection)
  const [input, setInput] = useInputSettings()
  const [statsMode, setStatsMode] = useStatsMode()
  const isFullscreen = useIsFullscreen()
  const [dockHidden, setDockHidden] = useState(false)
  const [handleDimmed, setHandleDimmed] = useState(false)
  const [cursorNearHandle, setCursorNearHandle] = useState(false)
  const [captured, setCaptured] = useState(false)
  const [openMenuCount, setOpenMenuCount] = useState(0)

  const showDock = !dockHidden || !connected

  useEffect(() => {
    if (showDock || cursorNearHandle) {
      setHandleDimmed(false)
      return
    }
    const timer = window.setTimeout(() => setHandleDimmed(true), HANDLE_FADE_DELAY_MS)
    return () => clearTimeout(timer)
  }, [showDock, cursorNearHandle])

  const gaming = useGamingMouse(connection, simpleMode ? "gaming" : input.mouse, (mouse) =>
    setInput((s) => ({ ...s, mouse })),
  )

  const handlePointerLockChange = useCallback((locked: boolean) => {
    setCaptured(locked)
    if (locked) setDockHidden(true)
  }, [])

  const leave = useCallback(() => {
    const focusControls = () => {
      flushSync(() => setDockHidden(false))
      controls.current?.focus()
    }
    if (document.fullscreenElement) void document.exitFullscreen().then(focusControls)
    else focusControls()
  }, [])

  const touchSupported = settings.info?.touchSupported ?? null
  let touch = input.touch
  if (touch === "touchscreen" && touchSupported !== true) touch = "direct"
  if (simpleMode) touch = "trackpad"
  const inputAvailable = settings.info?.inputAvailable === true
  const controllerSupported = settings.info?.gamepadSupported === true
  const showController =
    connected &&
    controllerSupported &&
    !controllerLayoutLoading &&
    (openMenuCount === 0 || editingController) &&
    (editingController || controllerVisible(actualVisibility, automaticController, false))

  const inputSender = useRemoteInput({
    connection: inputAvailable && !editingController ? connection : undefined,
    stageRef: stage,
    videoRef: video,
    ...input,
    mouse: gaming.mouse,
    rateHz: simpleMode ? 125 : input.rateHz,
    touch,
    onLeaveKeyboard: leave,
    onPointerLockChange: handlePointerLockChange,
  })

  useEffect(() => {
    if (editingController && document.pointerLockElement) document.exitPointerLock()
  }, [editingController])

  const trackMenu = useCallback((open: boolean) => {
    setOpenMenuCount((count) => Math.max(0, count + (open ? 1 : -1)))
  }, [])

  const toggleFullscreen = useCallback(() => {
    if (document.fullscreenElement) void document.exitFullscreen()
    else void viewerRef.current?.requestFullscreen()
  }, [])

  let endMessage = ""
  if (state.status === "failed") endMessage = state.error
  if (state.status === "ended") {
    const reasons = {
      replaced: "This stream was opened in another viewer.",
      userDisconnected: "Viewer disconnected.",
      agentShutdown: "The streamer shut down.",
      captureFailed: "Game capture failed.",
      connectionLost: "The stream connection was lost.",
    }
    endMessage = state.reason ? reasons[state.reason] : "The viewer session ended."
  }

  const showCaptureHint =
    connected && inputAvailable && !captured && !showController && gaming.mouse === "relative"

  const canReconnect =
    state.status === "ended" || state.status === "failed" || state.status === "idle"

  return (
    <PortalContainerProvider container={portalContainer}>
      <TooltipProvider>
        <section
          ref={viewerRef}
          className="embedded-viewer [&:fullscreen]:[width:100%] [&:fullscreen]:[height:100%] relative w-full h-full min-w-0 [background:#000] [color:#f0f4f7] overflow-hidden"
          aria-label="Game viewer"
        >
          <h1 className="sr-only absolute w-[1px] h-[1px] p-0 m-[-1px] overflow-hidden [clip:rect(0,_0,_0,_0)] whitespace-nowrap [border:0]">
            {title}
          </h1>
          <span
            role="status"
            className="sr-only absolute w-[1px] h-[1px] p-0 m-[-1px] overflow-hidden [clip:rect(0,_0,_0,_0)] whitespace-nowrap [border:0]"
          >
            {state.status}
          </span>

          <div
            ref={stage}
            className="stream-stage [&:focus]:outline-none [&:focus-visible]:outline-none [&_video:focus]:outline-none [&_video:focus-visible]:outline-none [&:fullscreen]:[width:100%] [&:fullscreen]:[height:100%] relative flex items-center justify-center w-full h-full min-w-0 min-h-0 [background:#000] overflow-hidden [&_video]:block [&_video]:w-full [&_video]:h-full [&_video]:min-w-0 [&_video]:min-h-0 [&_video]:max-w-full [&_video]:max-h-full [&_video]:object-contain [&_video]:[object-position:center] [&_video]:[touch-action:none]"
            tabIndex={inputAvailable ? 0 : undefined}
            role="application"
            aria-label="Game input"
            aria-description={`Press ${LEAVE_SHORTCUT} to return to controls.`}
          >
            <video ref={video} playsInline aria-label="Game video" />
          </div>

          {showController && connection && (
            <ControllerOverlay
              key={editingController ? "editing" : "playing"}
              channel={connection.input}
              layout={controllerLayout ?? fallbackLayout}
              editing={editingController}
              onSave={onControllerLayoutChange ?? setFallbackLayout}
              onCancel={() => setEditingController(false)}
            />
          )}
          {connection && connected && (
            <StatsHud
              connection={connection}
              videoRef={video}
              targetFps={settings.info?.settings.framerate}
              source={settings.info?.source}
              mode={statsMode}
            />
          )}

          {isFullscreen && (
            <div
              className="viewer-fullscreen-hint absolute top-2.5 right-2.5 z-[15] inline-flex items-center gap-[5px] h-5.5 p-[0_8px] rounded-[7px] [background:rgb(12_14_16_/_22%)] [backdrop-filter:blur(8px)] [-webkit-backdrop-filter:blur(8px)] [box-shadow:0_0_0_1px_rgb(255_255_255_/_7%)] [color:rgb(245_248_250_/_92%)] [opacity:0.35] [font-family:ui-monospace,_'JetBrains_Mono',_Menlo,_monospace] text-[0.64rem] font-semibold leading-[1] whitespace-nowrap select-none pointer-events-none [&_svg]:w-[11px] [&_svg]:h-[11px]"
              aria-hidden="true"
            >
              <LogOut size={11} aria-hidden="true" />
              <span>Hold ESC</span>
            </div>
          )}

          {showDock ? (
            <div
              hidden={editingController}
              className="viewer-dock-wrap absolute top-3.5 left-[50%] [transform:translateX(-50%)] z-[20] max-w-[calc(100%_-_24px)]"
            >
              <div
                className="viewer-dock flex items-center gap-[3px] min-h-11.5 p-[5px_7px_5px_14px] rounded-[999px] [background:rgb(18_20_22_/_54%)] [backdrop-filter:blur(18px)] [-webkit-backdrop-filter:blur(18px)] [box-shadow:0_0_0_1px_rgb(255_255_255_/_11%),_0_14px_36px_rgb(0_0_0_/_34%)] [color:#f0f4f7] [animation:viewer-dock-enter_var(--duration-normal)_var(--ease-out)] max-[640px]:pl-[7px]"
                role="toolbar"
                aria-label="Stream controls"
              >
                <div className="viewer-dock-title flex items-center gap-2.5 p-[0_8px_0_4px] text-[0.84rem] font-bold whitespace-nowrap max-w-46 [&_span:last-child]:min-w-0 [&_span:last-child]:overflow-hidden [&_span:last-child]:text-ellipsis max-[640px]:hidden">
                  <span
                    className="viewer-live-dot [&[data-status='connecting']]:[background:#f5c97b] [&[data-status='connecting']]:[box-shadow:0_0_0_4px_rgb(245_201_123_/_22%)] [&[data-status='reconnecting']]:[background:#f5c97b] [&[data-status='reconnecting']]:[box-shadow:0_0_0_4px_rgb(245_201_123_/_22%)] [&[data-status='ended']]:[background:#f28b82] [&[data-status='ended']]:[box-shadow:0_0_0_4px_rgb(242_139_130_/_22%)] [&[data-status='failed']]:[background:#f28b82] [&[data-status='failed']]:[box-shadow:0_0_0_4px_rgb(242_139_130_/_22%)] [&[data-status='idle']]:[background:#f28b82] [&[data-status='idle']]:[box-shadow:0_0_0_4px_rgb(242_139_130_/_22%)] w-2 h-2 rounded-[50%] shrink-0 [background:#8fe3b0] [box-shadow:0_0_0_4px_rgb(143_227_176_/_20%)]"
                    data-status={state.status}
                    aria-hidden="true"
                  />
                  <span>{title}</span>
                </div>
                <span
                  className="viewer-dock-sep w-[1px] h-5 [background:rgb(255_255_255_/_14%)] m-[0_3px] shrink-0"
                  aria-hidden="true"
                />
                <ControllerMenu
                  visibility={actualVisibility}
                  onVisibilityChange={(value) => {
                    setEditingController(false)
                    const updateVisibility = onControllerVisibilityChange ?? setFallbackVisibility
                    updateVisibility(value)
                  }}
                  supported={connected && controllerSupported}
                  loading={controllerLayoutLoading}
                  layoutError={controllerLayoutError}
                  onEdit={() => setEditingController(true)}
                  onOpenChange={trackMenu}
                />
                {!simpleMode && (
                  <InputMenu
                    mouse={gaming.mouse}
                    gamingAvailable={gaming.available}
                    touch={touch}
                    rateHz={input.rateHz}
                    disabled={!connected || !inputAvailable}
                    touchSupported={touchSupported}
                    onMouseChange={gaming.select}
                    onTouchChange={(nextTouch) => setInput((s) => ({ ...s, touch: nextTouch }))}
                    onRateChange={(rateHz) => setInput((s) => ({ ...s, rateHz }))}
                    onOpenChange={trackMenu}
                  />
                )}
                {!simpleMode && (
                  <ShortcutsMenu
                    sender={inputSender}
                    disabled={!connected || !inputAvailable}
                    onOpenChange={trackMenu}
                  />
                )}
                <StreamSettingsMenu
                  simpleMode={simpleMode}
                  info={settings.info}
                  error={settings.error}
                  disabled={!connected}
                  onChange={settings.update}
                  onOpenChange={trackMenu}
                />
                <StatsMenu mode={statsMode} onModeChange={setStatsMode} onOpenChange={trackMenu} />
                <VolumeMenu
                  volume={audio.volume}
                  muted={audio.muted}
                  disabled={!connected}
                  onVolumeChange={audio.setVolume}
                  onToggleMuted={audio.toggleMuted}
                  onOpenChange={trackMenu}
                />
                <Tooltip>
                  <TooltipTrigger
                    render={
                      <Button
                        variant="quiet"
                        size="compact-icon"
                        className="viewer-pill-btn [&:hover:not(:disabled)]:[background:rgb(255_255_255_/_12%)]! [&:hover:not(:disabled)]:[color:#fff]! rounded-[999px]! [color:#dde6eb]! bg-transparent!"
                        onClick={toggleFullscreen}
                        aria-label={isFullscreen ? "Exit fullscreen" : "Fullscreen"}
                      />
                    }
                  >
                    {isFullscreen ? (
                      <Minimize size={17} aria-hidden="true" />
                    ) : (
                      <Maximize size={17} aria-hidden="true" />
                    )}
                  </TooltipTrigger>
                  <TooltipContent>{isFullscreen ? "Exit fullscreen" : "Fullscreen"}</TooltipContent>
                </Tooltip>
                {connected && (
                  <Tooltip>
                    <TooltipTrigger
                      render={
                        <Button
                          variant="quiet"
                          size="compact-icon"
                          className="viewer-pill-btn [&:hover:not(:disabled)]:[background:rgb(255_255_255_/_12%)]! [&:hover:not(:disabled)]:[color:#fff]! rounded-[999px]! [color:#dde6eb]! bg-transparent!"
                          onClick={() => setDockHidden(true)}
                          aria-label="Hide controls"
                        />
                      }
                    >
                      <ChevronUp size={17} aria-hidden="true" />
                    </TooltipTrigger>
                    <TooltipContent>Hide controls</TooltipContent>
                  </Tooltip>
                )}
                <span
                  className="viewer-dock-sep w-[1px] h-5 [background:rgb(255_255_255_/_14%)] m-[0_3px] shrink-0"
                  aria-hidden="true"
                />
                <Button
                  ref={controls}
                  variant="quiet"
                  size="compact"
                  className="viewer-pill-close [&:hover]:[background:rgb(255_255_255_/_20%)]! rounded-[999px]! p-[0_12px]! [background:rgb(255_255_255_/_11%)]! [color:#fff]! gap-1.5 max-[640px]:[&_span]:hidden"
                  onClick={() => {
                    onDisconnect()
                    onClose()
                  }}
                  aria-label="Close stream"
                >
                  <Unplug size={15} aria-hidden="true" />
                  <span>Close</span>
                </Button>
              </div>
            </div>
          ) : (
            <div
              className="viewer-notch-hit absolute top-0 left-[50%] [transform:translateX(-50%)] z-[20] p-[0_28px_14px] flex justify-center"
              onPointerEnter={() => setCursorNearHandle(true)}
              onPointerLeave={() => setCursorNearHandle(false)}
            >
              <button
                type="button"
                className="viewer-notch [&[data-dimmed='true']]:[opacity:0.35] [&:hover]:opacity-100 [&:hover]:[background:rgb(18_20_22_/_62%)] [&:hover]:[color:#fff] [&:hover]:[box-shadow:0_1px_0_1px_rgb(255_255_255_/_22%)] [&:focus-visible]:opacity-100 [&:focus-visible]:[background:rgb(18_20_22_/_62%)] [&:focus-visible]:[color:#fff] [&:focus-visible]:[box-shadow:0_1px_0_1px_rgb(255_255_255_/_22%)] [&:active]:[transform:scale(0.97)] inline-flex items-center justify-center w-19 h-7 [border:0] rounded-[0_0_14px_14px] [background:rgb(16_18_20_/_22%)] [backdrop-filter:blur(10px)] [-webkit-backdrop-filter:blur(10px)] [box-shadow:0_1px_0_1px_rgb(255_255_255_/_10%)] [color:rgb(255_255_255_/_56%)] cursor-pointer [animation:viewer-notch-enter_var(--duration-normal)_var(--ease-out)] [transition:opacity_var(--duration-normal)_var(--ease-out),_background-color_var(--duration-fast)_var(--ease-out),_color_var(--duration-fast)_var(--ease-out),_box-shadow_var(--duration-fast)_var(--ease-out),_transform_var(--duration-fast)_var(--ease-out)]"
                data-dimmed={handleDimmed}
                onClick={() => setDockHidden(false)}
                aria-label="Show stream controls"
              >
                <ChevronDown size={17} aria-hidden="true" />
              </button>
            </div>
          )}

          {!connected && (
            <div className="viewer-state-backdrop absolute inset-0 z-[12] grid place-items-center p-6 [background:rgb(0_0_0_/_56%)] [backdrop-filter:blur(8px)] [-webkit-backdrop-filter:blur(8px)] [animation:viewer-fade-enter_var(--duration-normal)_var(--ease-out)]">
              <div className="viewer-state-card flex flex-col items-center gap-2.5 max-w-105 p-[24px_28px] rounded-[18px] [background:rgb(18_20_22_/_72%)] [backdrop-filter:blur(18px)] [box-shadow:0_0_0_1px_rgb(255_255_255_/_12%)] [color:#eef3f6] text-center [animation:viewer-card-enter_var(--duration-normal)_var(--ease-out)] [&_h2]:[color:#fff] [&_h2]:text-[1.1rem] [&_p]:m-0 [&_p]:text-[0.86rem] [&_p]:[color:#b8c4ca] [&_p]:leading-[1.45]">
                {(state.status === "connecting" || state.status === "reconnecting") && (
                  <>
                    <LoaderCircle
                      size={22}
                      className="viewer-spin [animation:viewer-spin_900ms_linear_infinite]"
                      aria-hidden="true"
                    />
                    <h2>
                      {state.status === "reconnecting" ? "Reconnecting…" : "Connecting to stream…"}
                    </h2>
                    <p>{connectionNotice}</p>
                  </>
                )}
                {canReconnect && (
                  <>
                    <h2>{state.status === "failed" ? "Stream error" : "Stream disconnected"}</h2>
                    {endMessage && <p>{endMessage}</p>}
                    <div className="viewer-state-actions flex flex-wrap justify-center gap-2 mt-1.5">
                      <Button
                        variant="primary"
                        disabled={!canReconnectSession}
                        onClick={onReconnect}
                      >
                        <RefreshCw size={15} aria-hidden="true" />
                        Reconnect
                      </Button>
                      <Button variant="secondary" onClick={onClose}>
                        {closeLabel}
                      </Button>
                    </div>
                  </>
                )}
              </div>
            </div>
          )}

          {showCaptureHint && (
            <div
              className="viewer-capture-hint absolute bottom-5 left-[50%] [transform:translateX(-50%)] z-[15] inline-flex items-center gap-2 h-8 p-[0_14px] rounded-[999px] [background:rgb(16_18_20_/_48%)] [backdrop-filter:blur(14px)] [-webkit-backdrop-filter:blur(14px)] [box-shadow:0_0_0_1px_rgb(255_255_255_/_10%)] [color:#e6eef2] text-[0.76rem] font-semibold whitespace-nowrap pointer-events-none [animation:viewer-fade-enter_var(--duration-normal)_var(--ease-out)] [&_kbd]:[font:inherit] [&_kbd]:text-[0.7rem] [&_kbd]:font-bold [&_kbd]:p-[1px_6px] [&_kbd]:rounded-[5px] [&_kbd]:[background:rgb(255_255_255_/_12%)]"
              aria-live="polite"
            >
              <span>Click to capture cursor</span>
              <span className="viewer-hint-sep [opacity:0.4]" aria-hidden="true">
                ·
              </span>
              <span>
                Press <kbd>{LEAVE_SHORTCUT}</kbd> to release
              </span>
            </div>
          )}

          {settings.info?.inputUnavailableReason && connected && (
            <div
              className="viewer-input-warning absolute bottom-5 right-4 z-[15] p-[6px_12px] rounded-[10px] [background:rgb(18_20_22_/_64%)] [box-shadow:0_0_0_1px_rgb(255_255_255_/_12%)] [color:#f5c97b] text-[0.76rem] [animation:viewer-fade-enter_var(--duration-normal)_var(--ease-out)]"
              role="status"
            >
              {settings.info.inputUnavailableReason}
            </div>
          )}

          <div ref={portalContainer} className="viewer-portal-layer relative z-[30]" />
        </section>
      </TooltipProvider>
    </PortalContainerProvider>
  )
}
