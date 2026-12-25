import assert from "node:assert/strict"
import { afterEach, beforeEach, mock, test } from "node:test"
import {
  createControllerSender,
  neutralControllerState,
  receiveControllerProfile,
} from "@kumori/web-stream-client"

beforeEach(() => mock.timers.enable({ apis: ["setTimeout", "setInterval"] }))
afterEach(() => mock.timers.reset())
function setup() {
  const channel = Object.assign(new EventTarget(), {
    readyState: "open",
    messages: [],
    send(data) {
      this.messages.push(JSON.parse(data))
    },
  })
  const client = receiveControllerProfile(channel)
  const reply = (requestId = "", profile = "xbox360", generation = 1, error = null) =>
    channel.dispatchEvent(
      new MessageEvent("message", {
        data: JSON.stringify({ type: "gamepadProfile", requestId, profile, generation, error }),
      }),
    )
  return { channel, client, reply }
}

test("the workload advertises its actual profile and an acknowledged change clears held input", async () => {
  const { channel, client, reply } = setup()
  const sender = createControllerSender(channel)
  assert.equal(client.getSnapshot(), null)
  reply("", "dualsense", 3)
  assert.equal(client.getSnapshot().profile, "dualsense")
  sender.update({ ...neutralControllerState(), buttons: ["south"] })
  const switched = client.select("xbox360")
  const command = channel.messages.at(-1)
  assert.equal(command.profile, "xbox360")
  assert.equal(channel.messages.at(-2).state.buttons.length, 0)
  sender.update({ ...neutralControllerState(), buttons: ["east"] })
  mock.timers.tick(250)
  assert.equal(channel.messages.at(-1), command)
  reply("wrong-request", "xbox360", 4)
  assert.equal(client.getSnapshot().switching, true)
  reply(command.requestId, "xbox360", 4)
  await switched
  assert.equal(client.getSnapshot().profile, "xbox360")
  assert.equal(client.getSnapshot().generation, 4)
  const count = channel.messages.length
  mock.timers.tick(250)
  assert.equal(channel.messages.length, count)
  sender.dispose()
  client.dispose()
})

test("timeout holds input neutral until an explicit refresh confirms the current device", async () => {
  const { channel, client, reply } = setup()
  const sender = createControllerSender(channel)
  reply()
  const switched = client.select("dualsense")
  const rejected = assert.rejects(switched, /not confirmed/)
  const oldRequest = channel.messages.at(-1).requestId
  mock.timers.tick(5000)
  await rejected
  assert.equal(client.getSnapshot().available, false)
  reply(oldRequest, "dualsense", 2)
  assert.equal(client.getSnapshot().available, false)
  sender.update({ ...neutralControllerState(), buttons: ["south"] })
  const count = channel.messages.length
  mock.timers.tick(250)
  assert.equal(channel.messages.length, count)
  const refreshed = client.refresh()
  reply(channel.messages.at(-1).requestId, "dualsense", 2)
  await refreshed
  assert.equal(client.getSnapshot().available, true)
  assert.equal(client.getSnapshot().profile, "dualsense")
  sender.dispose()
  client.dispose()
})

test("a rejected switch reflects the actual retained profile and disconnect rejects pending work", async () => {
  const { channel, client, reply } = setup()
  reply()
  const switched = client.select("dualsense")
  const rejected = assert.rejects(switched, /Could not switch/)
  reply(channel.messages.at(-1).requestId, "xbox360", 1, "Could not switch controller. Try again.")
  await rejected
  assert.equal(client.getSnapshot().profile, "xbox360")
  const pending = client.select("dualsense")
  const closed = assert.rejects(pending, /lost/)
  channel.dispatchEvent(new Event("close"))
  await closed
  assert.equal(client.getSnapshot().available, false)
  client.dispose()
})

test("confirmed detachment preserves generation and generation changes reset active senders", () => {
  const { channel, client, reply } = setup()
  const sender = createControllerSender(channel)
  reply("", "xbox360", 1)
  sender.update({ ...neutralControllerState(), buttons: ["south"] })
  // External reattachment with same profile name but new generation resets held input.
  reply("", "xbox360", 2)
  assert.deepEqual(channel.messages.at(-1), { type: "gamepad", state: neutralControllerState() })
  assert.equal(client.getSnapshot().generation, 2)
  // Confirmed detachment preserves generation so UI can distinguish it from timeouts.
  reply("", null, 3, null)
  assert.deepEqual(client.getSnapshot(), {
    profile: null,
    generation: 3,
    available: false,
    switching: false,
    error: null,
  })
  sender.dispose()
  client.dispose()
})
