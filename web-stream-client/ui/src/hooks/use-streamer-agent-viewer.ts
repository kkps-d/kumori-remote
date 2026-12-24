import { connectToStreamerAgent, type OpenConnection } from "@kumori/web-stream-client"
import { useStreamerAgentViewer as useSharedViewer } from "../index"
export function useStreamerAgentViewer(open: OpenConnection = connectToStreamerAgent) {
  return useSharedViewer(open)
}
