import assert from "node:assert/strict"
import test from "node:test"
import { createStreamClient } from "@kumori/web-stream-client"

const flush = () => new Promise(setImmediate)
function fakeConnection() {
  const peerConnection = Object.assign(new EventTarget(), { connectionState: "connected" })
  const connection = {
    peerConnection,
    closes: 0,
    close() {
      this.closes++
    },
  }
  return connection
}
function change(connection, status) {
  connection.peerConnection.connectionState = status
  connection.peerConnection.dispatchEvent(new Event("connectionstatechange"))
}

test("a superseded connection cannot replace the current session", async () => {
  const pending = []
  const client = createStreamClient({
    openConnection: (target, signal) =>
      new Promise((resolve) => pending.push({ target, signal, resolve })),
  })
  const first = client.connect("first")
  const second = client.connect("second")
  assert.equal(pending[0].signal.aborted, true)
  const current = fakeConnection()
  pending[1].resolve(current)
  await second
  const stale = fakeConnection()
  pending[0].resolve(stale)
  await first
  assert.equal(stale.closes, 1)
  assert.equal(client.getSnapshot().connection, current)
  client.dispose()
  client.dispose()
  assert.equal(current.closes, 1)
  change(current, "failed")
  assert.equal(client.getSnapshot().status, "idle")
  await assert.rejects(client.connect("after disposal"), /disposed/)
})

test("disconnect cancels a pending attempt and ignores its late failure", async () => {
  let reject, signal
  const client = createStreamClient({
    openConnection: (_, abort) => {
      signal = abort
      return new Promise((_, fail) => {
        reject = fail
      })
    },
  })
  const pending = client.connect("pc")
  client.disconnect()
  assert.equal(signal.aborted, true)
  reject(new Error("late"))
  await pending
  assert.equal(client.getSnapshot().status, "idle")
  client.dispose()
})

test("disconnection reports recovery without starting another connection", async () => {
  const connection = fakeConnection()
  let opens = 0
  const client = createStreamClient({
    openConnection: async () => {
      opens++
      return connection
    },
  })
  const states = []
  const unsubscribe = client.subscribe(() => states.push(client.getSnapshot().status))
  await client.connect("pc")
  change(connection, "disconnected")
  change(connection, "connected")
  change(connection, "failed")
  assert.deepEqual(states, ["connecting", "connected", "reconnecting", "connected", "failed"])
  assert.equal(opens, 1)
  assert.equal(connection.closes, 1)
  unsubscribe()
  client.dispose()
  assert.equal(states.at(-1), "failed")
})

test("game availability ends the session and clears its timers", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] })
  const connection = Object.assign(fakeConnection(), { isAvailable: async () => false })
  const client = createStreamClient({ openConnection: async () => connection })
  await client.connect("instance")
  t.mock.timers.tick(1500)
  await flush()
  assert.equal(client.getSnapshot().status, "ended")
  assert.equal(connection.closes, 1)
  t.mock.timers.tick(10000)
  assert.equal(connection.closes, 1)
  client.dispose()
})

test("a relayed disconnection keeps the existing eight second failure deadline", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] })
  const connection = Object.assign(fakeConnection(), { isAvailable: async () => true })
  const client = createStreamClient({ openConnection: async () => connection })
  await client.connect("instance")
  change(connection, "disconnected")
  t.mock.timers.tick(7999)
  assert.equal(client.getSnapshot().status, "reconnecting")
  t.mock.timers.tick(1)
  assert.equal(client.getSnapshot().status, "failed")
  client.dispose()
  await flush()
})
