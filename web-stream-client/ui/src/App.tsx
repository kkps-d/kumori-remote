import { sessionEndMessage } from "@kumori/web-stream-client"
import { useEffect, useState } from "react"

import { GameSessionViewer } from "@/components/game-session-viewer"
import { ConnectScreen } from "@/components/connect-screen"
import { ViewerScreen } from "@/components/viewer-screen"
import { useStreamerAgentViewer } from "@/hooks/use-streamer-agent-viewer"
import { launchStreamerAgentFromSearch, launchGameFromSearch } from "@/lib/launch"

function StreamerAgentApp() {
  const { state, connect, disconnect } = useStreamerAgentViewer()
  const [launch] = useState(() =>
    launchStreamerAgentFromSearch(window.location.search, window.location.hostname),
  )
  const [useStreamerAgentDefaults, setUseStreamerAgentDefaults] = useState(Boolean(launch))

  useEffect(() => {
    if (!launch) return
    // Defer until after Strict Mode finishes its initial effect cleanup.
    const timer = window.setTimeout(() => void connect(launch), 0)
    return () => window.clearTimeout(timer)
  }, [connect, launch])

  function connectManually(address: string) {
    setUseStreamerAgentDefaults(false)
    return connect(address)
  }

  if (state.status === "idle" || state.status === "ended" || state.status === "failed") {
    return (
      <ConnectScreen
        onConnect={connectManually}
        initialAddress={state.status === "idle" ? undefined : state.address}
        error={state.status === "failed" ? state.error : undefined}
        notice={state.status === "ended" ? sessionEndMessage(state.reason ?? null) : undefined}
      />
    )
  }

  return (
    <ViewerScreen
      address={state.address}
      connection={state.connection}
      status={state.status}
      onDisconnect={disconnect}
      useStreamerAgentDefaults={useStreamerAgentDefaults}
    />
  )
}

export default function App() {
  const [game] = useState(() => launchGameFromSearch(window.location.search))
  return game ? <GameSessionViewer instanceId={game} /> : <StreamerAgentApp />
}
