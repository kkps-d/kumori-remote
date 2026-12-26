import {
  defaultControllerLayout,
  parseControllerLayout,
  connectHttpSession,
  type ControllerLayout,
  type OpenConnection,
} from "@kumori/web-stream-client";
import {
  StreamViewer,
  useStreamerAgentViewer,
  useLocalControllerVisibility,
} from "@kumori/web-stream-ui";
import { useEffect, useMemo, useRef, useState } from "react";
import { api, streamRequest, validateStreamSessionEndpoint } from "./api";
import type { Game, Workload } from "./types";

export function EmbeddedViewer({
  workloadId,
  workloads,
  games,
  onClose,
  mode = "simple",
}: {
  workloadId: string;
  workloads?: Workload[];
  games?: Game[];
  onClose: () => void;
  mode?: "simple" | "full";
}) {
  const [controllerLayout, setControllerLayout] = useState(defaultControllerLayout);
  const [controllerLoading, setControllerLoading] = useState(true);
  const [controllerError, setControllerError] = useState("");
  const [controllerVisibility, setControllerVisibility] = useLocalControllerVisibility();
  useEffect(() => {
    let active = true;
    api<{ layout: unknown }>("/api/v1/preferences/controller")
      .then(({ layout }) => {
        if (!active) return;
        const parsed = parseControllerLayout(layout);
        if (layout !== null && !parsed) throw new Error("Unsupported layout");
        setControllerLayout(parsed ?? defaultControllerLayout());
      })
      .catch(() => {
        if (active)
          setControllerError(
            "Could not load your saved controller layout. Using defaults for this session.",
          );
      })
      .finally(() => {
        if (active) setControllerLoading(false);
      });
    return () => {
      active = false;
    };
  }, []);
  async function saveControllerLayout(layout: ControllerLayout) {
    await api("/api/v1/preferences/controller", "PUT", { layout });
    setControllerLayout(layout);
    setControllerError("");
  }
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
          phonePairing: true,
          validateSessionUrl: (url) => validateStreamSessionEndpoint(base, url),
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
    } else if (
      workloadState === "failed" &&
      state.status !== "ended" &&
      state.status !== "failed" &&
      state.status !== "idle"
    ) {
      // A terminal SSE/status reply can follow the management poll by a moment.
      const timer = window.setTimeout(disconnect, 1000);
      return () => clearTimeout(timer);
    }
  }, [workload, workloadState, disconnect, onClose, state.status]);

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

  return (
    <div className="h-svh">
      <StreamViewer
        state={state}
        controllerLayout={controllerLayout}
        onControllerLayoutChange={saveControllerLayout}
        controllerLayoutLoading={controllerLoading}
        controllerLayoutError={controllerError}
        controllerVisibility={controllerVisibility}
        onControllerVisibilityChange={setControllerVisibility}
        mode={mode}
        title={title}
        onDisconnect={disconnect}
        onReconnect={() => void connect(workloadId)}
        onClose={onClose}
        canReconnectSession={eligible}
        closeLabel="Back to library"
        connectionNotice="Closing the stream leaves your game running on the server."
      />
    </div>
  );
}
