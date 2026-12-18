import { Button } from "@kumori/ui";
import { LEAVE_SHORTCUT, connectHttpSession, type OpenConnection } from "@kumori/web-stream-client";
import { useCallback, useEffect, useMemo, useRef } from "react";
import { useStreamerAgentViewer } from "../../../web-stream-client/ui/src/hooks/use-streamer-agent-viewer";
import {
  useRemoteInput,
  useInputSettings,
  useGamingMouse,
} from "../../../web-stream-client/ui/src/hooks/use-remote-input";
import { useStreamPlayback } from "../../../web-stream-client/ui/src/hooks/use-stream-playback";
import { useStreamSettings } from "../../../web-stream-client/ui/src/hooks/use-stream-settings";
import { InputMenu } from "../../../web-stream-client/ui/src/components/input-menu";
import { StreamSettingsPicker } from "../../../web-stream-client/ui/src/components/stream-settings-picker";
import { streamRequest, validateStreamEndpoint } from "./api";
import type { Workload } from "./types";

export function EmbeddedViewer({
  workloadId,
  workloads,
  onClose,
}: {
  workloadId: string;
  workloads?: Workload[];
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
  // A stale management observation alone must not interrupt healthy media.
  useEffect(() => {
    if (
      workload &&
      (workload.desired === "stopped" ||
        ["stopped", "failed"].includes(workload.state ?? workload.status))
    )
      disconnect();
  }, [workload, disconnect]);
  const connection = "connection" in state ? state.connection : undefined;
  const stage = useRef<HTMLDivElement>(null);
  const video = useRef<HTMLVideoElement>(null);
  const controls = useRef<HTMLButtonElement>(null);
  const settings = useStreamSettings(connection, true);
  const audio = useStreamPlayback(video, location.origin, connection);
  const [input, setInput] = useInputSettings();
  const gaming = useGamingMouse(connection, input.mouse, (mouse) =>
    setInput((s) => ({ ...s, mouse })),
  );
  const leave = useCallback(() => {
    if (document.fullscreenElement) void document.exitFullscreen();
    controls.current?.focus();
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
  });
  const connected = state.status === "connected";
  let message: string = state.status;
  if (state.status === "failed") message = state.error;
  if (state.status === "ended") {
    const reasons = {
      replaced: "This stream was opened in another viewer.",
      userDisconnected: "Viewer disconnected.",
      agentShutdown: "The streamer shut down.",
      captureFailed: "Game capture failed.",
      connectionLost: "The stream connection was lost.",
    };
    message = state.reason ? reasons[state.reason] : "The viewer session ended.";
  }
  return (
    <section className="embedded-viewer" aria-label="Game viewer">
      <h1>Game stream</h1>
      <div className="stream-controls">
        <Button ref={controls} variant="secondary" onClick={onClose}>
          Close stream
        </Button>
        <Button variant="secondary" disabled={!connected} onClick={audio.toggleMuted}>
          {audio.muted ? "Enable audio" : "Mute audio"}
        </Button>
        <Button
          variant="secondary"
          onClick={() => {
            if (document.fullscreenElement) void document.exitFullscreen();
            else void stage.current?.requestFullscreen();
          }}
        >
          Fullscreen
        </Button>
        <InputMenu
          mouse={gaming.mouse}
          gamingAvailable={gaming.available}
          touch={touch}
          rateHz={input.rateHz}
          disabled={!connected || !inputAvailable}
          touchSupported={touchSupported}
          onMouseChange={gaming.select}
          onTouchChange={(touch) => setInput((s) => ({ ...s, touch }))}
          onRateChange={(rateHz) => setInput((s) => ({ ...s, rateHz }))}
        />
        <StreamSettingsPicker
          info={settings.info}
          error={settings.error}
          disabled={!connected}
          onChange={settings.update}
        />
        {(state.status === "ended" || state.status === "failed" || state.status === "idle") && (
          <Button disabled={!eligible} onClick={() => void connect(workloadId)}>
            Reconnect
          </Button>
        )}
      </div>
      <p role="status">{message}</p>
      <p className="muted">
        Closing the stream leaves your game running. Press {LEAVE_SHORTCUT} to release input and
        return to controls.
      </p>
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
      {settings.info?.inputUnavailableReason && <p>{settings.info.inputUnavailableReason}</p>}
    </section>
  );
}
