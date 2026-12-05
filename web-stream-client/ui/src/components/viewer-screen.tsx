import { flushSync } from "react-dom"
import { Badge, Button, Tooltip, TooltipContent, TooltipTrigger } from "@kumori/ui"
import { useCallback, useEffect, useRef, useState, type ReactNode } from "react"
import {
  ChevronDown,
  ChevronUp,
  LoaderCircle,
  Maximize,
  Minimize,
  MousePointer2,
  Unplug,
  Volume2,
  VolumeX,
} from "lucide-react"

import { InputMenu } from "@/components/input-menu"
import { ShortcutsMenu } from "@/components/shortcuts-menu"
import { StatsOverlay } from "@/components/stats-overlay"
import { StatsMenu } from "@/components/stats-menu"
import { StreamSettingsPicker } from "@/components/stream-settings-picker"
import { useGamingMouse, useInputSettings, useRemoteInput } from "@/hooks/use-remote-input"
import { useStreamPlayback } from "@/hooks/use-stream-playback"
import { useStreamSettings } from "@/hooks/use-stream-settings"
import { useIsFullscreen, useStatsVisibility } from "@/hooks/use-viewer-controls"
import { LEAVE_SHORTCUT } from "@kumori/web-stream-client"
import { captureThumbnail, rememberDevice } from "@/lib/recent-devices"
import type { StreamerAgentConnection } from "@kumori/web-stream-client"

interface ViewerScreenProps {
  address: string
  connection?: StreamerAgentConnection
  status: "connecting" | "connected" | "reconnecting"
  onDisconnect: () => void
  useStreamerAgentDefaults: boolean
  gameSession?: boolean
}

const statusLabels = {
  connecting: "Connecting…",
  connected: "Connected",
  reconnecting: "Reconnecting…",
}

// The first capture waits a moment so the stream has settled past its first frames.
const FIRST_THUMBNAIL_DELAY_MS = 2000
const THUMBNAIL_INTERVAL_MS = 60_000
const TOOLBAR_HANDLE_HIDE_DELAY_MS = 2000

export function ViewerScreen({
  address,
  connection,
  status,
  onDisconnect,
  useStreamerAgentDefaults,
  gameSession = false,
}: ViewerScreenProps) {
  const connected = status === "connected"
  const stageRef = useRef<HTMLDivElement>(null)
  const toolbarRef = useRef<HTMLDivElement>(null)
  const [toolbarHidden, setToolbarHidden] = useState(false)
  const [handleVisible, setHandleVisible] = useState(true)
  const [cursorNearHandle, setCursorNearHandle] = useState(false)
  useEffect(() => {
    if (!toolbarHidden || cursorNearHandle) return
    const timeout = setTimeout(() => setHandleVisible(false), TOOLBAR_HANDLE_HIDE_DELAY_MS)
    return () => clearTimeout(timeout)
  }, [toolbarHidden, cursorNearHandle])

  const videoRef = useRef<HTMLVideoElement>(null)
  const [statsVisibility, setStatsVisibility] = useStatsVisibility()
  const isFullscreen = useIsFullscreen()
  const streamSettings = useStreamSettings(connection, useStreamerAgentDefaults)
  const [inputSettings, setInputSettings] = useInputSettings()
  const info = streamSettings.info
  const inputUnavailableReason =
    info?.inputAvailable === null ? "Input availability is unknown." : info?.inputUnavailableReason
  const touchSupported = info?.touchSupported ?? null
  const touch =
    touchSupported !== true && inputSettings.touch === "touchscreen"
      ? "direct"
      : inputSettings.touch
  // Returning from remote input must also recover controls hidden by the viewer.
  const focusToolbar = useCallback(() => {
    const focusControls = () => {
      // Reveal before focusing so the remote-input shortcut can leave the stage immediately.
      flushSync(() => setToolbarHidden(false))
      toolbarRef.current?.querySelector("button")?.focus()
    }
    if (document.fullscreenElement) void document.exitFullscreen().then(focusControls)
    else focusControls()
  }, [])
  const inputAvailable =
    info?.inputAvailable === true ||
    (gameSession && info?.inputAvailable === undefined && !inputUnavailableReason)
  const inputConnection = inputAvailable ? connection : undefined
  const gaming = useGamingMouse(inputConnection, inputSettings.mouse, (mouse) =>
    setInputSettings((current) => ({ ...current, mouse })),
  )
  const [captured, setCaptured] = useState(false)
  const inputSender = useRemoteInput({
    connection: inputConnection,
    stageRef,
    videoRef,
    onLeaveKeyboard: focusToolbar,
    ...inputSettings,
    mouse: gaming.mouse,
    onPointerLockChange: setCaptured,
    touch,
  })

  const audio = useStreamPlayback(videoRef, address, connection)
  const audioUnavailableReason =
    info?.audioAvailable === null ? "Audio availability is unknown." : info?.audioUnavailableReason

  // Remember the device for the connect screen, refreshing its thumbnail so one survives a closed tab.
  useEffect(() => {
    const video = videoRef.current
    if (gameSession || !connected || !video) return
    rememberDevice(address)
    const saveThumbnail = () => rememberDevice(address, captureThumbnail(video))
    let interval: ReturnType<typeof setInterval> | undefined
    const firstCapture = setTimeout(() => {
      saveThumbnail()
      interval = setInterval(saveThumbnail, THUMBNAIL_INTERVAL_MS)
    }, FIRST_THUMBNAIL_DELAY_MS)
    return () => {
      clearTimeout(firstCapture)
      clearInterval(interval)
    }
  }, [connected, address, gameSession])

  function disconnect() {
    // Store what the user last saw.
    if (!gameSession && connected && videoRef.current)
      rememberDevice(address, captureThumbnail(videoRef.current))
    onDisconnect()
  }

  function toggleFullscreen() {
    if (document.fullscreenElement) document.exitFullscreen()
    else stageRef.current?.requestFullscreen()
  }

  let connectingLabel = `Connecting to ${address}…`
  if (gameSession) connectingLabel = "Connecting to the game…"
  if (status === "reconnecting") connectingLabel = "Connection lost. Reconnecting…"

  return (
    <main
      className="viewer-screen"
      onPointerMove={(event) => {
        if (event.pointerType === "touch") return
        const bounds = event.currentTarget.getBoundingClientRect()
        const near =
          Math.abs(event.clientX - (bounds.left + bounds.width / 2)) <= 80 &&
          event.clientY - bounds.top <= 64
        setCursorNearHandle(near)
        if (near) setHandleVisible(true)
      }}
      onPointerLeave={() => setCursorNearHandle(false)}
    >
      <h1 className="sr-only">Web Stream Client</h1>
      <header id="viewer-toolbar" className="viewer-toolbar" hidden={toolbarHidden}>
        <div className="viewer-identity">
          <Badge size="compact" className="viewer-status" role="status">
            {statusLabels[status]}
          </Badge>
          <span className="viewer-address">{gameSession ? "Game stream" : address}</span>
        </div>

        <div ref={toolbarRef} className="viewer-actions">
          {inputUnavailableReason ? (
            <ToolbarButton label={`Input unavailable: ${inputUnavailableReason}`} disabled>
              <MousePointer2 aria-hidden />
            </ToolbarButton>
          ) : (
            <InputMenu
              mouse={gaming.mouse}
              gamingAvailable={gaming.available}
              touch={touch}
              rateHz={inputSettings.rateHz}
              disabled={!connected}
              touchSupported={touchSupported}
              onMouseChange={gaming.select}
              onTouchChange={(touch) => setInputSettings((current) => ({ ...current, touch }))}
              onRateChange={(rateHz) => setInputSettings((current) => ({ ...current, rateHz }))}
            />
          )}
          <ShortcutsMenu sender={inputSender} disabled={!connected || !!inputUnavailableReason} />
          <StreamSettingsPicker
            info={streamSettings.info}
            error={streamSettings.error}
            disabled={!connected}
            onChange={streamSettings.update}
          />
          <StatsMenu
            basic={statsVisibility.basic}
            advanced={statsVisibility.advanced}
            onBasicChange={(basic) => setStatsVisibility((current) => ({ ...current, basic }))}
            onAdvancedChange={(advanced) =>
              setStatsVisibility((current) => ({ ...current, advanced }))
            }
          />
          {audioUnavailableReason ? (
            <ToolbarButton
              label={`No audio: ${audioUnavailableReason}`}
              disabled
              onClick={audio.toggleMuted}
            >
              <VolumeX />
            </ToolbarButton>
          ) : (
            <ToolbarButton
              label={audio.muted ? "Unmute audio" : "Mute audio"}
              onClick={audio.toggleMuted}
            >
              {audio.muted ? <VolumeX /> : <Volume2 />}
            </ToolbarButton>
          )}
          <ToolbarButton
            label={isFullscreen ? "Exit fullscreen" : "Fullscreen"}
            onClick={toggleFullscreen}
          >
            {isFullscreen ? <Minimize /> : <Maximize />}
          </ToolbarButton>
          {/* Icon-only on phones so the toolbar fits. */}
          <Button
            variant="secondary"
            size="compact"
            className="viewer-disconnect"
            aria-label="Disconnect"
            onClick={disconnect}
          >
            <Unplug aria-hidden />
            <span>Disconnect</span>
          </Button>
        </div>
      </header>

      <Button
        variant="secondary"
        size="compact-icon"
        className="viewer-toolbar-toggle"
        data-collapsed={toolbarHidden || undefined}
        data-visible={handleVisible || cursorNearHandle || undefined}
        data-near={cursorNearHandle || undefined}
        aria-label={toolbarHidden ? "Show top bar" : "Hide top bar"}
        title={toolbarHidden ? "Show top bar" : "Hide top bar"}
        aria-expanded={!toolbarHidden}
        aria-controls="viewer-toolbar"
        onClick={() => {
          setHandleVisible(true)
          setToolbarHidden((hidden) => !hidden)
        }}
      >
        {toolbarHidden ? <ChevronDown aria-hidden /> : <ChevronUp aria-hidden />}
      </Button>
      <div className="viewer-viewport">
        {/* Focusable so it receives the keys sent to the remote computer. */}
        <div
          ref={stageRef}
          tabIndex={inputUnavailableReason ? undefined : 0}
          role="application"
          aria-label={gameSession ? "Game stream" : `Remote desktop of ${address}`}
          aria-description={
            inputUnavailableReason
              ? "Remote input is unavailable."
              : `Keys go to the remote computer. Press ${LEAVE_SHORTCUT} to return to the toolbar.`
          }
          className="viewer-stage"
        >
          <video
            ref={videoRef}
            // Touches are forwarded, so the browser mustn't pan or zoom on them.
            className="size-full touch-none object-contain"
            aria-hidden
            playsInline
          />
          {!connected && (
            // The dimmed backdrop keeps the text readable over the last frame of a lost stream.
            <div
              role="status"
              className="absolute inset-0 flex items-center justify-center gap-2 bg-black/60 text-sm text-white"
            >
              <LoaderCircle
                className="size-4 animate-spin motion-reduce:animate-none"
                aria-hidden
              />
              {connectingLabel}
            </div>
          )}
          {connected &&
            (gaming.lost || (gaming.mouse === "gaming" && !gaming.absolute && !captured)) && (
              <div className="pointer-events-none absolute inset-x-2 bottom-4 flex flex-col items-center gap-1 text-center text-sm text-white">
                {gaming.lost ? (
                  <p role="status" className="rounded bg-black/60 px-3 py-1.5">
                    Gaming mode unavailable. Using Relative.
                  </p>
                ) : (
                  <p className="rounded bg-black/60 px-3 py-1.5 [@media(any-pointer:coarse)_and_(not_(any-pointer:fine))]:hidden">
                    Click to capture cursor
                  </p>
                )}
              </div>
            )}
          {(statsVisibility.basic || statsVisibility.advanced) && connected && connection && (
            <StatsOverlay
              connection={connection}
              videoRef={videoRef}
              targetFps={streamSettings.info?.settings.framerate}
              source={streamSettings.info?.source}
              basic={statsVisibility.basic}
              advanced={statsVisibility.advanced}
            />
          )}
        </div>
      </div>
    </main>
  )
}

function ToolbarButton({
  label,
  disabled = false,
  onClick,
  children,
}: {
  label: string
  disabled?: boolean
  onClick?: () => void
  children: ReactNode
}) {
  // A disabled button stays focusable and hoverable so its tooltip can say why.
  return (
    <Tooltip>
      <TooltipTrigger
        render={
          <Button
            variant="quiet"
            size="compact-icon"
            aria-label={label}
            disabled={disabled}
            focusableWhenDisabled
            className="data-disabled:opacity-50"
            onClick={onClick}
          />
        }
      >
        {children}
      </TooltipTrigger>
      <TooltipContent>{label}</TooltipContent>
    </Tooltip>
  )
}
