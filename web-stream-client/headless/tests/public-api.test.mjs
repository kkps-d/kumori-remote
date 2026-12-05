import assert from "node:assert/strict"
import { spawnSync } from "node:child_process"
import test from "node:test"

test("built package imports without browser globals or any UI dependencies", () => {
  const script = `
    for (const name of ["window", "document", "navigator", "HTMLVideoElement", "RTCPeerConnection", "EventSource", "localStorage"]) {
      Object.defineProperty(globalThis, name, { get() { throw new Error("Accessed " + name + " while importing") } })
    }
    const api = await import("@kumori/web-stream-client")
    const client = api.createStreamClient()
    if (client.getSnapshot().status !== "idle") throw new Error("Incorrect initial state")
    client.dispose()
  `
  const result = spawnSync(process.execPath, ["--input-type=module", "-e", script], {
    encoding: "utf8",
  })
  assert.equal(result.status, 0, result.stderr)
})
