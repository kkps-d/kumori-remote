import {
  attachRemoteInput,
  attachStreamPlayback,
  createInputSender,
  createStreamClient,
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
import { resolveSimpleStreamSettings } from "./simple-settings";
import {
  readAudioSettings,
  readInputSettings,
  readStatsMode,
  readStreamSettings,
  resolveSavedStreamSettings,
  saveAudioSettings,
  saveInputSettings,
  saveStatsMode,
  saveStreamSettings,
  type AudioSettings,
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
  connection?: StreamerAgentConnection,
) {
  const [audio, setAudio] = useState<AudioSettings>(readAudioSettings);
  const preference = useRef(audio);
  const lastAudibleVolume = useRef(audio.volume > 0 ? audio.volume : 1);
  const playback = useRef<ReturnType<typeof attachStreamPlayback> | undefined>(undefined);

  useEffect(() => {
    const video = videoRef.current;
    if (!video || !connection) return;
    const { volume, muted } = preference.current;
    video.volume = volume;
    const binding = attachStreamPlayback(video, connection.stream, {
      muted: muted || volume === 0,
      onChange: (next) => {
        setAudio((current) =>
          current.muted === next.muted ? current : { ...current, muted: next.muted },
        );
      },
    });
    playback.current = binding;
    return () => {
      binding.dispose();
      playback.current = undefined;
    };
  }, [videoRef, connection]);

  const setVolume = useCallback(
    (nextVolume: number) => {
      const clamped = Math.min(1, Math.max(0, nextVolume));
      if (clamped > 0) lastAudibleVolume.current = clamped;
      const next: AudioSettings = { volume: clamped, muted: clamped === 0 };
      preference.current = next;
      saveAudioSettings(next);
      setAudio(next);
      if (videoRef.current) videoRef.current.volume = clamped;
      playback.current?.setMuted(next.muted);
    },
    [videoRef],
  );

  const toggleMuted = useCallback(() => {
    const current = preference.current;
    const isEffectivelyMuted = audio.muted || audio.volume === 0;
    let next: AudioSettings;
    if (isEffectivelyMuted) {
      const restored = current.volume > 0 ? current.volume : lastAudibleVolume.current;
      next = { volume: restored > 0 ? restored : 1, muted: false };
    } else {
      if (audio.volume > 0) lastAudibleVolume.current = audio.volume;
      next = { volume: audio.volume, muted: true };
    }
    preference.current = next;
    saveAudioSettings(next);
    setAudio(next);
    if (videoRef.current) videoRef.current.volume = next.volume;
    playback.current?.setMuted(next.muted);
  }, [audio.muted, audio.volume, videoRef]);

  return {
    volume: audio.volume,
    muted: audio.muted || audio.volume === 0,
    setVolume,
    toggleMuted,
  };
}

interface StreamSettingsState {
  connection: StreamerAgentConnection;
  info?: StreamInfo;
  error?: string;
}

export function useStreamSettings(
  connection: StreamerAgentConnection | undefined,
  simpleMode = false,
) {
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

    async function load(
      active: StreamerAgentConnection,
    ): Promise<Omit<StreamSettingsState, "connection">> {
      let info: StreamInfo;
      try {
        info = await active.getStreamInfo();
      } catch (error) {
        return { error: errorMessage(error) };
      }

      const saved = readStreamSettings();
      if (!saved && !simpleMode) return { info };
      const resolved = simpleMode
        ? resolveSimpleStreamSettings(info, saved?.height)
        : resolveSavedStreamSettings(saved!, info);
      const changed =
        (resolved.width !== undefined && resolved.width !== info.settings.width) ||
        (resolved.height !== undefined && resolved.height !== info.settings.height) ||
        (resolved.framerate !== undefined && resolved.framerate !== info.settings.framerate) ||
        (resolved.bitrateKbps !== undefined &&
          resolved.bitrateKbps !== info.settings.bitrateKbps) ||
        (resolved.encoder !== undefined && resolved.encoder !== info.settings.encoder);
      if (!changed) return { info };
      try {
        return { info: await active.updateStreamSettings(resolved) };
      } catch (error) {
        return { info, error: errorMessage(error) };
      }
    }

    connection.input.addEventListener("close", refresh);
    void load(connection).then((result) => {
      if (!cancelled) setState({ connection, ...result });
    });

    return () => {
      cancelled = true;
      connection.input.removeEventListener("close", refresh);
    };
  }, [connection, simpleMode]);

  const update = useCallback(
    async (change: Partial<StreamSettings>) => {
      if (!connection) return;
      try {
        const info = await connection.updateStreamSettings(change);
        setState({ connection, info });
        saveStreamSettings(info, simpleMode);
      } catch (error) {
        setState((previous) => ({ ...previous, connection, error: errorMessage(error) }));
      }
    },
    [connection, simpleMode],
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
  preferredMouse: MouseMode,
  onChange?: (mouse: MouseMode) => void,
) {
  const state = useSyncExternalStore(
    connection?.gamingMouse.subscribe ?? noGamingSubscription,
    connection?.gamingMouse.getSnapshot ?? noGamingState,
  );
  const available = state === "relative" || state === "absolute";
  let mouse: MouseMode = preferredMouse;
  if (preferredMouse === "gaming" && !available) mouse = "relative";

  return {
    mouse,
    available,
    select(next: MouseMode) {
      if (next === "gaming" && !available) return;
      onChange?.(next);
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
