import {
  attachRemoteInput,
  attachStreamPlayback,
  createInputSender,
  createStreamClient,
  isLocalAgent,
  type MouseMode,
  type OpenConnection,
  type StreamerAgentConnection,
  type StreamInfo,
  type StreamSettings,
} from "@kumori/web-stream-client";
import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
  type RefObject,
} from "react";
import {
  readAudioMuted,
  readInputSettings,
  readStatsMode,
  saveAudioMuted,
  saveInputSettings,
  saveStatsMode,
  type InputSettings,
  type StatsMode,
} from "./saved-settings";

export function useStreamerAgentViewer(openConnection: OpenConnection) {
  const client = useMemo(() => createStreamClient({ openConnection }), [openConnection]);
  const state = useSyncExternalStore(client.subscribe, client.getSnapshot);

  useEffect(() => {
    window.addEventListener("pagehide", client.disconnect);
    return () => {
      window.removeEventListener("pagehide", client.disconnect);
      // Strict Mode reuses this client after its effect probe, so keep it reusable.
      client.disconnect();
    };
  }, [client]);

  return { state, connect: client.connect, disconnect: client.disconnect };
}

export function useStreamPlayback(
  videoRef: RefObject<HTMLVideoElement | null>,
  address: string,
  connection?: StreamerAgentConnection,
) {
  const [muted, setMuted] = useState(() => readAudioMuted() || isLocalAgent(address));
  const preference = useRef(muted);
  const playback = useRef<ReturnType<typeof attachStreamPlayback> | undefined>(undefined);

  useEffect(() => {
    const video = videoRef.current;
    if (!video || !connection) return;
    const binding = attachStreamPlayback(video, connection.stream, {
      muted: preference.current,
      onChange: (next) => setMuted(next.muted),
    });
    playback.current = binding;
    return () => {
      binding.dispose();
      playback.current = undefined;
    };
  }, [videoRef, connection]);

  const toggleMuted = useCallback(() => {
    const next = !muted;
    preference.current = next;
    saveAudioMuted(next);
    setMuted(next);
    playback.current?.setMuted(next);
  }, [muted]);

  return { muted, toggleMuted };
}

interface StreamSettingsState {
  connection: StreamerAgentConnection;
  info?: StreamInfo;
  error?: string;
}

export function useStreamSettings(connection: StreamerAgentConnection | undefined) {
  const [state, setState] = useState<StreamSettingsState>();
  const current = state?.connection === connection ? state : undefined;

  useEffect(() => {
    if (!connection) return;
    let cancelled = false;

    const refresh = () => {
      connection.getStreamInfo().then(
        (info) => {
          if (!cancelled) setState((previous) => ({ ...previous, connection, info }));
        },
        () => {},
      );
    };

    connection.input.addEventListener("close", refresh);
    connection.getStreamInfo().then(
      (info) => {
        if (!cancelled) setState({ connection, info });
      },
      (error) => {
        if (!cancelled) setState({ connection, error: errorMessage(error) });
      },
    );

    return () => {
      cancelled = true;
      connection.input.removeEventListener("close", refresh);
    };
  }, [connection]);

  const update = useCallback(
    async (change: Partial<StreamSettings>) => {
      if (!connection) return;
      try {
        const info = await connection.updateStreamSettings(change);
        setState({ connection, info });
      } catch (error) {
        setState((previous) => ({ ...previous, connection, error: errorMessage(error) }));
      }
    },
    [connection],
  );

  return { info: current?.info, error: current?.error, update };
}

interface RemoteInputOptions extends Omit<InputSettings, "mouse"> {
  mouse: MouseMode;
  connection?: StreamerAgentConnection;
  stageRef: RefObject<HTMLElement | null>;
  videoRef: RefObject<HTMLVideoElement | null>;
  onLeaveKeyboard: () => void;
  sendEscapeOnPointerRelease?: boolean;
  onPointerLockChange?: (locked: boolean, automatic?: boolean) => void;
}

export function useRemoteInput({
  connection,
  stageRef,
  videoRef,
  rateHz,
  mouse,
  touch,
  onLeaveKeyboard,
  sendEscapeOnPointerRelease,
  onPointerLockChange,
}: RemoteInputOptions) {
  const sender = useMemo(() => connection && createInputSender(connection.input), [connection]);

  useEffect(() => {
    sender?.setRate(rateHz);
  }, [sender, rateHz]);

  useEffect(() => {
    const stage = stageRef.current;
    const video = videoRef.current;
    if (!connection || !sender || !stage || !video) return;
    const binding = attachRemoteInput({
      connection,
      sender,
      stage,
      video,
      mouse,
      touch,
      onLeaveKeyboard,
      sendEscapeOnPointerRelease,
      onPointerLockChange,
    });
    return binding.dispose;
  }, [
    connection,
    sender,
    stageRef,
    videoRef,
    mouse,
    touch,
    onLeaveKeyboard,
    sendEscapeOnPointerRelease,
    onPointerLockChange,
  ]);

  return sender;
}

export function useInputSettings() {
  const [settings, setSettings] = useState(readInputSettings);

  useEffect(() => {
    saveInputSettings(settings);
  }, [settings]);

  return [settings, setSettings] as const;
}

const noGamingState = () => null;
const noGamingSubscription = () => () => {};

export function useGamingMouse(
  connection: StreamerAgentConnection | undefined,
  manualMouse: InputSettings["mouse"],
  onManualChange?: (mouse: InputSettings["mouse"]) => void,
) {
  const state = useSyncExternalStore(
    connection?.gamingMouse.subscribe ?? noGamingSubscription,
    connection?.gamingMouse.getSnapshot ?? noGamingState,
  );
  const [selected, setSelected] = useState(false);
  const available = state === "relative" || state === "absolute";
  let mouse: MouseMode = manualMouse;
  if (selected) mouse = available ? "gaming" : "relative";

  return {
    mouse,
    available,
    select(next: MouseMode) {
      if (next === "gaming") {
        if (available) setSelected(true);
      } else {
        setSelected(false);
        onManualChange?.(next);
      }
    },
  };
}

export function useIsFullscreen() {
  const [isFullscreen, setIsFullscreen] = useState(() => document.fullscreenElement != null);

  useEffect(() => {
    const update = () => setIsFullscreen(document.fullscreenElement != null);
    document.addEventListener("fullscreenchange", update);
    return () => document.removeEventListener("fullscreenchange", update);
  }, []);

  return isFullscreen;
}

export function useStatsMode() {
  const [mode, setMode] = useState<StatsMode>(readStatsMode);

  useEffect(() => {
    saveStatsMode(mode);
  }, [mode]);

  return [mode, setMode] as const;
}

function errorMessage(error: unknown) {
  return error instanceof Error ? error.message : String(error);
}
