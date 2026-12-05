import { useEffect, useMemo, useSyncExternalStore } from "react"
import {
  connectToStreamerAgent,
  createStreamClient,
  type OpenConnection,
} from "@kumori/web-stream-client"

/** React owns page navigation; the headless client owns the connection lifecycle. */
export function useStreamerAgentViewer(openConnection: OpenConnection = connectToStreamerAgent) {
  const client = useMemo(() => createStreamClient({ openConnection }), [openConnection])
  const state = useSyncExternalStore(client.subscribe, client.getSnapshot)

  useEffect(() => {
    window.addEventListener("pagehide", client.disconnect)
    return () => {
      window.removeEventListener("pagehide", client.disconnect)
      // Strict Mode reuses this client after its effect probe, so keep it reusable.
      client.disconnect()
    }
  }, [client])

  return { state, connect: client.connect, disconnect: client.disconnect }
}
