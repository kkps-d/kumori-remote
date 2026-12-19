import {
  Button,
  PortalContainerProvider,
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
} from "@kumori/ui";
import { LEAVE_SHORTCUT, connectHttpSession, type OpenConnection } from "@kumori/web-stream-client";
import {
  ChevronDown,
  ChevronUp,
  LoaderCircle,
  LogOut,
  Maximize,
  Minimize,
  RefreshCw,
  Unplug,
} from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { flushSync } from "react-dom";
import { streamRequest, validateStreamEndpoint } from "./api";
import type { Game, Workload } from "./types";
import {
  useGamingMouse,
  useInputSettings,
  useIsFullscreen,
  useRemoteInput,
  useStatsMode,
  useStreamerAgentViewer,
  useStreamPlayback,
  useStreamSettings,
} from "./viewer/hooks";
import { InputMenu } from "./viewer/InputMenu";
import { StatsHud } from "./viewer/StatsHud";
import { StatsMenu } from "./viewer/StatsMenu";
import { StreamSettingsMenu } from "./viewer/StreamSettingsMenu";
import { VolumeMenu } from "./viewer/VolumeMenu";

const HANDLE_FADE_DELAY_MS = 2000;

export function EmbeddedViewer({
  workloadId,
  workloads,
  games,
  onClose,
}: {
  workloadId: string;
  workloads?: Workload[];
  games?: Game[];
  onClose: () => void;
}) {
  const open = useMemo<OpenConnection>(() => {
    const base = new URL(
      `/api/v1/workloads/${encodeURIComponent(workloadId)}/stream`,
      location.origin,
    );
    const request = streamRequest(base);
    return async (_, signal) => {
      const response = await request(new URL(`${base.href}/ice`), { signal });
      if (!response.ok) throw new Error(await response.text());
      const ice = await response.json();
      signal.throwIfAborted();
      return connectHttpSession(
        new URL(`${base.href}/offer`),
        signal,
        { iceServers: ice.iceServers, iceTransportPolicy: "relay" },
        {
          request,
          observeSession: true,
          validateSessionUrl: (url) => validateStreamEndpoint(base, url),
        },
      );
    };
  }, [workloadId]);

  const { state, connect, disconnect } = useStreamerAgentViewer(open);
  const workload = workloads?.find((w) => w.workloadId === workloadId);
  const game = workload ? games?.find((g) => g.softwareId === workload.softwareId) : undefined;
  const title = game?.softwareName ?? "Game stream";
  const eligible = !!workload?.streamReady && !workload.stale && workload.desired === "running";
  const initial = useRef(false);

  useEffect(() => {
    if (!eligible || initial.current) return;
    // Strict Mode probes cleanup before this timer can create an offer.
    const timer = window.setTimeout(() => {
      initial.current = true;
      void connect(workloadId);
    }, 0);
    return () => clearTimeout(timer);
  }, [eligible, connect, workloadId]);

  useEffect(() => {
    const stop = () => {
      disconnect();
      onClose();
    };
    window.addEventListener("viewer-dispose", stop);
    return () => window.removeEventListener("viewer-dispose", stop);
  }, [disconnect, onClose]);

  const autoClosed = useRef(false);
  const workloadState = workload ? (workload.state ?? workload.status) : undefined;

  // A stale management observation alone must not interrupt healthy media.
  useEffect(() => {
    if (!workload) return;
    if (workload.desired === "stopped" || workloadState === "stopped") {
      disconnect();
      if (!autoClosed.current) {
        autoClosed.current = true;
        onClose();
      }
    } else if (workloadState === "failed") {
      disconnect();
    }
  }, [workload, workloadState, disconnect, onClose]);

  useEffect(() => {
    if (
      state.status === "ended" &&
      state.reason === "agentShutdown" &&
      workloadState !== "failed"
    ) {
      if (!autoClosed.current) {
        autoClosed.current = true;
        onClose();
      }
    }
  }, [state, workloadState, onClose]);

  const connection = "connection" in state ? state.connection : undefined;
  const connected = state.status === "connected";
  const viewerRef = useRef<HTMLElement>(null);
  const portalContainer = useRef<HTMLDivElement>(null);
  const stage = useRef<HTMLDivElement>(null);
  const video = useRef<HTMLVideoElement>(null);
  const controls = useRef<HTMLButtonElement>(null);
  const settings = useStreamSettings(connection);
  const audio = useStreamPlayback(video, connection);
  const [input, setInput] = useInputSettings();
  const [statsMode, setStatsMode] = useStatsMode();
  const isFullscreen = useIsFullscreen();
  const [dockHidden, setDockHidden] = useState(false);
  const [handleDimmed, setHandleDimmed] = useState(false);
  const [cursorNearHandle, setCursorNearHandle] = useState(false);
  const [captured, setCaptured] = useState(false);
  const [, setOpenMenuCount] = useState(0);

  const showDock = !dockHidden || !connected;

  useEffect(() => {
    if (showDock || cursorNearHandle) {
      setHandleDimmed(false);
      return;
    }
    const timer = window.setTimeout(() => setHandleDimmed(true), HANDLE_FADE_DELAY_MS);
    return () => clearTimeout(timer);
  }, [showDock, cursorNearHandle]);

  const gaming = useGamingMouse(connection, input.mouse, (mouse) =>
    setInput((s) => ({ ...s, mouse })),
  );

  const handlePointerLockChange = useCallback((locked: boolean) => {
    setCaptured(locked);
    if (locked) setDockHidden(true);
  }, []);

  const leave = useCallback(() => {
    const focusControls = () => {
      flushSync(() => setDockHidden(false));
      controls.current?.focus();
    };
    if (document.fullscreenElement) void document.exitFullscreen().then(focusControls);
    else focusControls();
  }, []);

  const touchSupported = settings.info?.touchSupported ?? null;
  const touch = input.touch === "touchscreen" && touchSupported !== true ? "direct" : input.touch;
  const inputAvailable = settings.info?.inputAvailable === true;

  useRemoteInput({
    connection: inputAvailable ? connection : undefined,
    stageRef: stage,
    videoRef: video,
    ...input,
    mouse: gaming.mouse,
    touch,
    onLeaveKeyboard: leave,
    onPointerLockChange: handlePointerLockChange,
  });

  const trackMenu = useCallback((open: boolean) => {
    setOpenMenuCount((count) => Math.max(0, count + (open ? 1 : -1)));
  }, []);

  const toggleFullscreen = useCallback(() => {
    if (document.fullscreenElement) void document.exitFullscreen();
    else void viewerRef.current?.requestFullscreen();
  }, []);

  let endMessage = "";
  if (state.status === "failed") endMessage = state.error;
  if (state.status === "ended") {
    const reasons = {
      replaced: "This stream was opened in another viewer.",
      userDisconnected: "Viewer disconnected.",
      agentShutdown: "The streamer shut down.",
      captureFailed: "Game capture failed.",
      connectionLost: "The stream connection was lost.",
    };
    endMessage = state.reason ? reasons[state.reason] : "The viewer session ended.";
  }

  const showCaptureHint = connected && inputAvailable && !captured && gaming.mouse === "relative";

  const canReconnect =
    state.status === "ended" || state.status === "failed" || state.status === "idle";

  return (
    <PortalContainerProvider container={portalContainer}>
      <TooltipProvider>
        <section ref={viewerRef} className="embedded-viewer" aria-label="Game viewer">
          <h1 className="sr-only">{title}</h1>
          <span role="status" className="sr-only">
            {state.status}
          </span>

          <div
            ref={stage}
            className="stream-stage"
            tabIndex={inputAvailable ? 0 : undefined}
            role="application"
            aria-label="Game input"
            aria-description={`Press ${LEAVE_SHORTCUT} to return to controls.`}
          >
            <video ref={video} playsInline aria-label="Game video" />
          </div>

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
            <div className="viewer-fullscreen-hint" aria-hidden="true">
              <LogOut size={11} aria-hidden="true" />
              <span>Hold ESC</span>
            </div>
          )}

          {showDock ? (
            <div className="viewer-dock-wrap">
              <div className="viewer-dock" role="toolbar" aria-label="Stream controls">
                <div className="viewer-dock-title">
                  <span className="viewer-live-dot" data-status={state.status} aria-hidden="true" />
                  <span>{title}</span>
                </div>
                <span className="viewer-dock-sep" aria-hidden="true" />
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
                <StreamSettingsMenu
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
                        className="viewer-pill-btn"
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
                          className="viewer-pill-btn"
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
                <span className="viewer-dock-sep" aria-hidden="true" />
                <Button
                  ref={controls}
                  variant="quiet"
                  size="compact"
                  className="viewer-pill-close"
                  onClick={onClose}
                  aria-label="Close stream"
                >
                  <Unplug size={15} aria-hidden="true" />
                  <span>Close</span>
                </Button>
              </div>
            </div>
          ) : (
            <div
              className="viewer-notch-hit"
              onPointerEnter={() => setCursorNearHandle(true)}
              onPointerLeave={() => setCursorNearHandle(false)}
            >
              <button
                type="button"
                className="viewer-notch"
                data-dimmed={handleDimmed}
                onClick={() => setDockHidden(false)}
                aria-label="Show stream controls"
              >
                <ChevronDown size={17} aria-hidden="true" />
              </button>
            </div>
          )}

          {!connected && (
            <div className="viewer-state-backdrop">
              <div className="viewer-state-card">
                {(state.status === "connecting" || state.status === "reconnecting") && (
                  <>
                    <LoaderCircle size={22} className="viewer-spin" aria-hidden="true" />
                    <h2>
                      {state.status === "reconnecting" ? "Reconnecting…" : "Connecting to stream…"}
                    </h2>
                    <p>Closing the stream leaves your game running on the server.</p>
                  </>
                )}
                {canReconnect && (
                  <>
                    <h2>{state.status === "failed" ? "Stream error" : "Stream disconnected"}</h2>
                    {endMessage && <p>{endMessage}</p>}
                    <div className="viewer-state-actions">
                      <Button
                        variant="primary"
                        disabled={!eligible}
                        onClick={() => void connect(workloadId)}
                      >
                        <RefreshCw size={15} aria-hidden="true" />
                        Reconnect
                      </Button>
                      <Button variant="secondary" onClick={onClose}>
                        Back to library
                      </Button>
                    </div>
                  </>
                )}
              </div>
            </div>
          )}

          {showCaptureHint && (
            <div className="viewer-capture-hint" aria-live="polite">
              <span>Click to capture cursor</span>
              <span className="viewer-hint-sep" aria-hidden="true">
                ·
              </span>
              <span>
                Press <kbd>{LEAVE_SHORTCUT}</kbd> to release
              </span>
            </div>
          )}

          {settings.info?.inputUnavailableReason && connected && (
            <div className="viewer-input-warning" role="status">
              {settings.info.inputUnavailableReason}
            </div>
          )}

          <div ref={portalContainer} className="viewer-portal-layer" />
        </section>
      </TooltipProvider>
    </PortalContainerProvider>
  );
}
