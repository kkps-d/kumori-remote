import { useEffect, useRef } from "react"
import type { StreamerAgentConnection, StreamClientState } from "@kumori/web-stream-client"
import {
  useLocalControllerLayout,
  useLocalControllerVisibility,
} from "../viewer/controller-preferences"
import { StreamViewer } from "../index"
import { captureThumbnail, rememberDevice } from "../lib/recent-devices"

interface ViewerScreenProps {
  address: string
  connection?: StreamerAgentConnection
  status: "connecting" | "connected" | "reconnecting"
  onDisconnect: () => void
  gameSession?: boolean
}

export function ViewerScreen({
  address,
  connection,
  status,
  onDisconnect,
  gameSession = false,
}: ViewerScreenProps) {
  const [controllerLayout, saveControllerLayout] = useLocalControllerLayout()
  const [controllerVisibility, saveControllerVisibility] = useLocalControllerVisibility()
  const videoRef = useRef<HTMLVideoElement>(null)
  useEffect(() => {
    if (gameSession || status !== "connected") return
    rememberDevice(address)
    const capture = () => {
      if (videoRef.current) rememberDevice(address, captureThumbnail(videoRef.current))
    }
    const first = setTimeout(capture, 2000)
    const interval = setInterval(capture, 60_000)
    return () => {
      capture()
      clearTimeout(first)
      clearInterval(interval)
    }
  }, [address, status, gameSession])
  function disconnect() {
    if (!gameSession && status === "connected" && videoRef.current) {
      rememberDevice(address, captureThumbnail(videoRef.current))
    }
    onDisconnect()
  }
  const state = { status, address, connection } as StreamClientState
  return (
    <div className="h-svh">
      <StreamViewer
        state={state}
        mode="full"
        title={gameSession ? "Game stream" : address}
        videoRef={videoRef}
        controllerLayout={controllerLayout}
        onControllerLayoutChange={saveControllerLayout}
        controllerVisibility={controllerVisibility}
        onControllerVisibilityChange={saveControllerVisibility}
        onDisconnect={disconnect}
        onClose={() => {}}
        onReconnect={onDisconnect}
      />
    </div>
  )
}
