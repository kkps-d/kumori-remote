import assert from "node:assert/strict"
import test from "node:test"
import { receiveGamingMouseState } from "@kumori/web-stream-client"

test("keeps the initial state before a viewer subscribes and invalidates it on close", () => {
  const channel = new EventTarget()
  const state = receiveGamingMouseState(channel)
  assert.equal(state.getSnapshot(), null)
  function send(data) {
    channel.dispatchEvent(new MessageEvent("message", { data }))
  }
  send('{"type":"gamingMouseState","mode":"absolute"}')
  assert.equal(state.getSnapshot(), "absolute")
  const changes = []
  const unsubscribe = state.subscribe(() => changes.push(state.getSnapshot()))
  send('{"type":"gamingMouseState","mode":"absolute"}')
  send('{"type":"gamingMouseState","mode":"relative"}')
  send('{"type":"gamingMouseState","mode":"invalid"}')
  send("corrupt")
  channel.dispatchEvent(new Event("close"))
  assert.deepEqual(changes, ["relative", "unavailable"])
  unsubscribe()
  assert.equal(receiveGamingMouseState(new EventTarget()).getSnapshot(), null)
})
