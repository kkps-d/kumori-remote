import { StreamViewer } from "../../src/index"
import { useState } from "react"
import { createRoot } from "react-dom/client"
import { ThemeProvider, TooltipProvider } from "@kumori/ui"
import { receiveControllerProfile } from "@kumori/web-stream-client"
import type { StreamerAgentConnection, StreamInfo, StreamSettings } from "@kumori/web-stream-client"
import { ConnectScreen } from "../../src/components/connect-screen"
import { ViewerScreen } from "../../src/components/viewer-screen"
import "../../src/index.css"

declare global {
  interface Window {
    viewerFixture: {
      changes: Partial<StreamSettings>[]
      inputs: string[]
      disconnected: boolean
      setPhoneConnected?: (connected: boolean) => void
    }
  }
}

window.viewerFixture = { changes: [], inputs: [], disconnected: false }
const options = new URLSearchParams(location.search)
const unavailable = options.has("unavailable")
let info: StreamInfo = {
  protocolVersion: 1,
  codecs: { video: ["H264"], audio: ["opus"] },
  inputMessages: [],
  configuredLimits: {
    maxResolution: { width: null, height: null },
    framerate: 60,
    bitrateKbps: 25000,
  },
  defaults: { framerate: 60, bitrateKbps: 15000 },
  sessionEvents: "sse",
  state: "active",
  source: { width: 1280, height: 720 },
  encoders: [
    { id: "x264", label: "Software H.264", available: true, unavailableReason: null },
    {
      id: "hardware",
      label: "Hardware H.264",
      available: false,
      unavailableReason: "No encoder matched the capture GPU (0000:01:00.0)",
    },
  ],
  settings: { width: 1280, height: 720, framerate: 60, bitrateKbps: 15000, encoder: "x264" },
  limits: { resolution: { width: 1280, height: 720 }, framerate: 60, bitrateKbps: 25000 },
  audioAvailable: !unavailable,
  inputAvailable: !unavailable,
  touchSupported: false,
  gamepadSupported: options.has("controller") && !unavailable,
  controllerCompanion: options.has("companion") && !unavailable,
  audioUnavailableReason: unavailable ? "No audio device" : null,
  inputUnavailableReason: unavailable ? "Input permission denied" : null,
}

// A real video element and media track exercise playback and containment without an agent.
const canvas = document.createElement("canvas")
canvas.width = 1280
canvas.height = 720
const context = canvas.getContext("2d")!
function drawTestFrame() {
  context.fillStyle = "#375765"
  context.fillRect(0, 0, canvas.width, canvas.height)
  context.fillStyle = "#f3f3f3"
  context.fillRect(160, 120, 960, 440)
  context.fillStyle = "#293b45"
  context.font = "32px sans-serif"
  context.fillText("Browser integration test stream", 210, 195)
}
drawTestFrame()
const stream = canvas.captureStream(1)
const timer = window.setInterval(drawTestFrame, 1000)
const peerConnection = new RTCPeerConnection()
const input = peerConnection.createDataChannel("input")
Object.defineProperty(input, "readyState", { value: "open" })
let profile: "xbox360" | "dualsense" = options.has("playstation") ? "dualsense" : "xbox360"
let generation = 1
function profileReply(requestId = "", error: string | null = null) {
  input.dispatchEvent(
    new MessageEvent("message", {
      data: JSON.stringify({ type: "gamepadProfile", requestId, profile, generation, error }),
    }),
  )
}
input.send = (data) => {
  window.viewerFixture.inputs.push(String(data))
  const message = JSON.parse(String(data))
  if (message.type === "gamepadProfile") {
    window.setTimeout(() => {
      if (options.has("profile-error") && message.profile) {
        profileReply(message.requestId, "Could not switch controller. Try again.")
        return
      }
      if (message.profile && message.profile !== profile) {
        profile = message.profile
        generation++
      }
      profileReply(message.requestId)
    }, 40)
  }
}
const controller = options.has("profiles") ? receiveControllerProfile(input) : undefined
if (controller) profileReply()

let phoneConnected = false
const phoneListeners = new Set<() => void>()
const setPhoneConnected = (next: boolean) => {
  phoneConnected = next
  phoneListeners.forEach((listener) => listener())
}
const phonePairing = options.has("companion")
  ? {
      getSnapshot: () => phoneConnected,
      subscribe(listener: () => void) {
        phoneListeners.add(listener)
        return () => phoneListeners.delete(listener)
      },
      async invite() {
        return {
          token: "0123456789abcdef0123456789abcdef",
          endpoint: new URL("http://127.0.0.1:8080/sessions/fedcba9876543210fedcba9876543210"),
          relayed: false,
        }
      },
      async revoke() {
        setPhoneConnected(false)
      },
    }
  : undefined
if (phonePairing) window.viewerFixture.setPhoneConnected = setPhoneConnected

const connection: StreamerAgentConnection = {
  peerConnection,
  stream,
  input,
  controller,
  phonePairing,
  gamingMouse: { dispose() {}, getSnapshot: () => null, subscribe: () => () => false },
  getStreamInfo: async () => info,
  updateStreamSettings: async (change) => {
    window.viewerFixture.changes.push(change)
    info = { ...info, settings: { ...info.settings, ...change } }
    return info
  },
  getEncodingStats: async () => ({ totalEncodeTimeMs: 0, framesEncoded: 0 }),
  close() {},
}
window.addEventListener("beforeunload", () => {
  clearInterval(timer)
  for (const track of stream.getTracks()) track.stop()
  peerConnection.close()
})

export function Fixture() {
  const [disconnected, setDisconnected] = useState(false)
  let content
  if (disconnected) {
    content = <ConnectScreen onConnect={() => setDisconnected(false)} />
  } else if (options.has("simple")) {
    content = (
      <div className="h-svh">
        <StreamViewer
          mode="simple"
          title="Test game"
          state={{ status: "connected", address: "test", connection }}
          onReconnect={() => {}}
          onClose={() => {}}
          onDisconnect={() => setDisconnected(true)}
        />
      </div>
    )
  } else {
    content = (
      <ViewerScreen
        address="192.168.1.20:8080"
        connection={connection}
        status={options.has("reconnecting") ? "reconnecting" : "connected"}
        onDisconnect={() => {
          window.viewerFixture.disconnected = true
          setDisconnected(true)
        }}
      />
    )
  }
  return (
    <ThemeProvider>
      <TooltipProvider>{content}</TooltipProvider>
    </ThemeProvider>
  )
}
createRoot(document.getElementById("root")!).render(<Fixture />)
