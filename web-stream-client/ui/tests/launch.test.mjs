import assert from "node:assert/strict"
import test from "node:test"
import { launchStreamerAgentFromSearch, launchGameFromSearch } from "../src/lib/launch.ts"

test("localAgent only accepts loopback addresses for automatic connections", () => {
  const viewerHost = "192.168.1.20"
  assert.equal(
    launchStreamerAgentFromSearch("?localAgent=127.0.0.1%3A8100", viewerHost),
    "127.0.0.1:8100",
  )
  assert.equal(
    launchStreamerAgentFromSearch("?localAgent=localhost%3A8100", viewerHost),
    "localhost:8100",
  )
  for (const address of [
    "example.org:8100",
    "127.0.0.1",
    "localhost:0",
    "localhost:65536",
    "localhost:8100/path",
  ]) {
    assert.equal(
      launchStreamerAgentFromSearch(
        new URLSearchParams({ localAgent: address }).toString(),
        viewerHost,
      ),
      undefined,
    )
  }
  assert.equal(launchStreamerAgentFromSearch("", viewerHost), undefined)
})

test("agentPort opens the streamer agent on the viewer's host", () => {
  const viewerHost = "192.168.1.20"
  assert.equal(launchStreamerAgentFromSearch("?agentPort=8100", viewerHost), "192.168.1.20:8100")
  for (const agentPort of ["0", "65536", "8e3", "8100/path", "other-host:8100"]) {
    assert.equal(
      launchStreamerAgentFromSearch(new URLSearchParams({ agentPort }).toString(), viewerHost),
      undefined,
    )
  }
})

test("game launch links accept only instance UUIDs", () => {
  const id = "11111111-1111-1111-1111-111111111111"
  assert.equal(launchGameFromSearch(`?instance=${id}`), id)
  for (const instance of ["", "../other", "invalid", `${id}/path`]) {
    assert.equal(launchGameFromSearch(new URLSearchParams({ instance }).toString()), undefined)
  }
})

test("HTTPS viewer launch retains secure signaling", () => {
  assert.equal(
    launchStreamerAgentFromSearch("?agentPort=18443", "192.168.1.20", "https:"),
    "https://192.168.1.20:18443",
  )
})
