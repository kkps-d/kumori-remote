import { useEffect } from "react"

import { ViewerScreen } from "@/components/viewer-screen"
import { Button, buttonVariants } from "@/components/ui/button"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { useStreamerAgentViewer } from "@/hooks/use-streamer-agent-viewer"
import { connectToGame } from "@/lib/game-connection"

export function GameSessionViewer({ instanceId }: { instanceId: string }) {
  const { state, connect, disconnect } = useStreamerAgentViewer(connectToGame)

  useEffect(() => {
    const launch = () => void connect(instanceId)
    // Defer until Strict Mode finishes its initial effect cleanup.
    const timer = window.setTimeout(launch, 0)
    const restore = (event: PageTransitionEvent) => {
      if (event.persisted) launch()
    }
    window.addEventListener("pageshow", restore)
    return () => {
      window.clearTimeout(timer)
      window.removeEventListener("pageshow", restore)
    }
  }, [connect, instanceId])

  if (state.status === "idle" || state.status === "ended" || state.status === "failed") {
    let title = "Game stream disconnected"
    let description = "Reconnect to resume your game, or return to your library."
    if (state.status === "ended") {
      title = "Game stream ended"
      description = "Return to your library to start another game."
    } else if (state.status === "failed") {
      title = "Couldn’t connect"
      description = state.error
    }
    return (
      <main className="grid min-h-svh place-items-center bg-muted/40 p-4">
        <Card className="w-full max-w-sm">
          <CardHeader>
            <CardTitle>{title}</CardTitle>
            <CardDescription role="status">{description}</CardDescription>
          </CardHeader>
          <CardContent className="flex flex-wrap gap-2">
            {state.status !== "ended" && (
              <Button onClick={() => void connect(instanceId)}>Retry</Button>
            )}
            <a href="/" className={buttonVariants({ variant: "outline" })}>
              Back to games
            </a>
          </CardContent>
        </Card>
      </main>
    )
  }

  return (
    <ViewerScreen
      address={instanceId}
      connection={state.connection}
      status={state.status}
      onDisconnect={disconnect}
      useStreamerAgentDefaults
      gameSession
    />
  )
}
