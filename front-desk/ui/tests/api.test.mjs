import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { stripTypeScriptTypes } from "node:module";

async function fixture(t) {
  const storage = new Map();
  function global(name, value) {
    const descriptor = Object.getOwnPropertyDescriptor(globalThis, name);
    Object.defineProperty(globalThis, name, { value, writable: true, configurable: true });
    t.after(() => {
      if (descriptor) Object.defineProperty(globalThis, name, descriptor);
      else delete globalThis[name];
    });
  }
  global("window", new EventTarget());
  global("location", { origin: "http://127.0.0.1" });
  global("sessionStorage", {
    getItem: (key) => storage.get(key),
    setItem: (key, value) => storage.set(key, value),
    removeItem: (key) => storage.delete(key),
  });
  const react = import.meta.resolve("react");
  const source = (await readFile(new URL("../src/api.ts", import.meta.url), "utf8")).replace(
    'from "react"',
    `from "${react}"`,
  );
  const compiled = stripTypeScriptTypes(source, { mode: "transform" });
  const api = await import(
    `data:text/javascript;base64,${Buffer.from(compiled).toString("base64")}#${Math.random()}`
  );
  const session = (accountId) => ({ csrfToken: accountId + "-token", account: { accountId } });
  api.setSession(session("alice"));
  return { api, session };
}

for (const status of [401, 429]) {
  test(`uncertain request keys survive ${status} and same-account reauthentication`, async (t) => {
    const { api, session } = await fixture(t);
    t.mock.method(globalThis, "fetch", async () => Response.json({ error: "retry" }, { status }));
    await assert.rejects(api.mutate("/api/v1/play", { softwareId: "game" }, "Play game"));
    const key = api.pendingActions()[0].key;
    api.setSession(null);
    assert.equal(api.pendingActions().length, 0);
    api.setSession(session("bob"));
    assert.equal(api.pendingActions().length, 0);
    api.setSession(session("alice"));
    assert.equal(api.pendingActions()[0].key, key);
  });
}

test("JSON stream errors become safe text and malformed bodies retain a useful fallback", async (t) => {
  const { api } = await fixture(t);
  const base = new URL("http://127.0.0.1/api/v1/workloads/game/stream");
  t.mock.method(
    globalThis,
    "fetch",
    async () =>
      new Response("{", {
        status: 503,
        headers: { "Content-Type": "application/json", "Content-Length": "1" },
      }),
  );
  const response = await api.streamRequest(base)(new URL(base + "/offer"));
  assert.match(await response.text(), /could not open the stream/);
  assert.match(response.headers.get("Content-Type"), /text\/plain/);
  assert.equal(response.headers.has("Content-Length"), false);
  assert.throws(() => api.validateStreamSessionEndpoint(base, new URL(base + "/offer")));
  assert.doesNotThrow(() =>
    api.validateStreamSessionEndpoint(base, new URL(base + "/sessions/abc-123")),
  );
});

test("in-memory uncertain keys remain account-scoped when browser storage is unavailable", async (t) => {
  const { api, session } = await fixture(t);
  t.mock.method(sessionStorage, "getItem", () => {
    throw new Error("storage denied");
  });
  t.mock.method(sessionStorage, "setItem", () => {
    throw new Error("storage denied");
  });
  t.mock.method(globalThis, "fetch", async () => Response.json({ error: "busy" }, { status: 429 }));
  await assert.rejects(api.mutate("/api/v1/play", { softwareId: "game" }, "Play game"));
  const key = api.pendingActions()[0].key;
  api.setSession(null);
  api.setSession(session("bob"));
  assert.equal(api.pendingActions().length, 0);
  api.setSession(session("alice"));
  assert.equal(api.pendingActions()[0].key, key);
});

test("late retry replies update the originating account after a login switch", async (t) => {
  const { api, session } = await fixture(t);
  let finish;
  t.mock.method(
    globalThis,
    "fetch",
    () =>
      new Promise((resolve) => {
        finish = resolve;
      }),
  );
  const pending = api.mutate("/api/v1/play", { softwareId: "game" }, "Play game");
  const key = api.pendingActions()[0].key;
  api.setSession(session("bob"));
  finish(Response.json({ error: "busy" }, { status: 429 }));
  await assert.rejects(pending);
  assert.equal(api.pendingActions().length, 0);
  api.setSession(session("alice"));
  assert.equal(api.pendingActions()[0].key, key);
  assert.equal(api.pendingActions()[0].sending, false);
});
