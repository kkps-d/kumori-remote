import type { Resolution, StreamLimits, StreamSettings } from "./streamer-agent-connection.ts"

export type SessionEndReason =
  | "replaced"
  | "userDisconnected"
  | "agentShutdown"
  | "captureFailed"
  | "connectionLost"

export interface SessionEnded {
  sessionId: string
  /** Null when the streamer agent no longer has a record of the session. */
  reason: SessionEndReason | null
}

export interface EndedSession extends SessionEnded {
  state: "ended"
  reason: SessionEndReason
}

export interface EncoderOption {
  id: string
  label: string
  available: boolean | null
  unavailableReason: string | null
}

export interface StreamerAgentCapabilities {
  protocolVersion: 1
  codecs: { video: ["H264"]; audio: ["opus"] }
  inputMessages: string[]
  configuredLimits: {
    maxResolution: { width: number | null; height: number | null }
    framerate: number
    bitrateKbps: number
  }
  defaults: { framerate: number; bitrateKbps: number }
  sessionEvents: "sse"
  source: Resolution | null
  encoders: EncoderOption[] | null
  audioAvailable: boolean | null
  inputAvailable: boolean | null
  touchSupported: boolean | null
  /** Missing on agents predating controller input. */
  gamepadSupported?: boolean | null
  audioUnavailableReason: string | null
  inputUnavailableReason: string | null
}

export interface ActiveSession extends StreamerAgentCapabilities {
  controllerCompanion?: boolean
  state: "active"
  // A successfully started stream has negotiated its source and encoder catalog.
  source: Resolution
  encoders: EncoderOption[]
  settings: StreamSettings
  limits: StreamLimits
}

export type SessionInfo = ActiveSession | EndedSession

export class SessionEndedError extends Error {
  readonly session: SessionEnded
  constructor(session: SessionEnded) {
    super(sessionEndMessage(session.reason))
    this.session = session
  }
}

export function sessionEndMessage(reason: SessionEndReason | null): string {
  switch (reason) {
    case "replaced":
      return "Another client connected to this streamer agent."
    case "userDisconnected":
      return "The stream was disconnected."
    case "agentShutdown":
      return "The streamer agent shut down."
    case "captureFailed":
      return "Screen capture or encoding stopped."
    case "connectionLost":
      return "The connection to the streamer agent was lost."
    default:
      return "The stream session has ended."
  }
}
