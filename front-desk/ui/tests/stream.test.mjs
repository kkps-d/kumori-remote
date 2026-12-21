import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { createInterface } from "node:readline";
import { test } from "node:test";
import { chromium } from "playwright";
import AxeBuilder from "@axe-core/playwright";

const pause = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
async function until(fn) {
  for (let n = 0; n < 100; n++) {
    if (await fn()) return;
    await pause(100);
  }
  throw new Error("Condition timed out");
}
function simulatedRTC() {
  window.__input = [];
  window.__peers = [];
  window.RTCPeerConnection = class extends EventTarget {
    iceGatheringState = "complete";
    connectionState = "connected";
    constructor(config) {
      super();
      window.__peers.push(this);
      if (config.iceTransportPolicy !== "relay") throw new Error("Relay required");
    }
    addTransceiver() {}
    createDataChannel() {
      this.channel = Object.assign(new EventTarget(), {
        readyState: "open",
        send: (data) => window.__input.push(JSON.parse(data)),
      });
      return this.channel;
    }
    async createOffer() {
      return { type: "offer", sdp: "v=0\r\na=candidate:1 1 udp 1 127.0.0.1 49160 typ relay\r\n" };
    }
    async setLocalDescription(value) {
      this.localDescription = value;
    }
    async setRemoteDescription() {
      const canvas = document.createElement("canvas");
      canvas.width = 1280;
      canvas.height = 720;
      this.timer = setInterval(() => {
        const ctx = canvas.getContext("2d");
        ctx.fillStyle = "#245d74";
        ctx.fillRect(0, 0, 1280, 720);
      }, 30);
      this.ontrack?.({ track: canvas.captureStream(30).getVideoTracks()[0] });
    }
    close() {
      clearInterval(this.timer);
      this.closed = true;
      this.channel.readyState = "closed";
    }
  };
}

test(
  "embedded viewer uses real authenticated HTTP/SSE and isolated simulated streamer/media",
  { timeout: 120000 },
  async (t) => {
    const child = spawn(
      "go",
      [
        "test",
        "-run",
        "^TestBrowserStreamFixtureServer$",
        "-timeout",
        "3m",
        "-v",
        "./internal/server",
      ],
      {
        env: { ...process.env, KUMORI_STREAM_FIXTURE: "1" },
        detached: true,
        stdio: ["ignore", "pipe", "pipe"],
      },
    );
    let log = "";
    child.stderr.on("data", (data) => {
      log += data;
    });
    const lines = createInterface({ input: child.stdout });
    const url = await new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error(log)), 45000);
      lines.on("line", (line) => {
        log += line + "\n";
        if (line.startsWith("KUMORI_UI_URL=")) {
          clearTimeout(timer);
          resolve(line.slice(14));
        }
      });
      child.on("exit", (code) => {
        clearTimeout(timer);
        reject(new Error(`fixture ${code}: ${log}`));
      });
    });
    t.after(() => {
      lines.close();
      process.kill(-child.pid, "SIGTERM");
    });
    const browser = await chromium.launch({
      executablePath: process.env.KUMORI_BROWSER_PATH || undefined,
      headless: true,
      args: ["--no-sandbox"],
    });
    t.after(() => browser.close());
    const context = await browser.newContext();
    await context.addInitScript(simulatedRTC);
    const page = await context.newPage();
    const errors = [];
    page.on("pageerror", (error) => errors.push(error.message));
    const requests = [];
    context.on("request", (request) => {
      if (request.url().includes("/stream/")) requests.push(request);
    });
    await page.goto(url);
    await page.getByLabel("Username", { exact: true }).fill("alice");
    await page.getByLabel("Password", { exact: true }).fill("test-password-long-enough");
    await page.getByRole("button", { name: "Sign in", exact: true }).click();
    await page.getByRole("link", { name: "Play", exact: true }).click();
    await page.getByRole("button", { name: "Resume stream", exact: true }).waitFor();
    assert.equal(requests.length, 0, "workload discovery must not open playback");
    await page.getByRole("button", { name: "Resume stream", exact: true }).click();
    await page
      .getByRole("status")
      .filter({ hasText: /^connected$/ })
      .waitFor();
    assert.equal(requests.filter((r) => r.url().endsWith("/offer")).length, 1);
    await until(() => page.locator("video").evaluate((v) => v.videoWidth > 0));
    // Display fits the viewport without overflowing its container.
    const stageFit = await page.evaluate(() => {
      const stage = document.querySelector(".stream-stage").getBoundingClientRect();
      const video = document.querySelector(".stream-stage video").getBoundingClientRect();
      return {
        stageW: Math.round(stage.width),
        stageH: Math.round(stage.height),
        videoW: Math.round(video.width),
        videoH: Math.round(video.height),
      };
    });
    assert.deepEqual(
      { w: stageFit.videoW, h: stageFit.videoH },
      { w: stageFit.stageW, h: stageFit.stageH },
      "video element must fit inside the stage viewport",
    );

    // Volume defaults to 100% unmuted, can be adjusted via dropdown slider, and persists in localStorage.
    assert.equal(await page.locator("video").evaluate((v) => v.muted), false);
    assert.equal(await page.locator("video").evaluate((v) => v.volume), 1);
    await page.getByRole("button", { name: "Volume", exact: true }).click();
    const slider = page.getByRole("slider", { name: "Volume level" });
    await slider.waitFor();
    assert.equal(await slider.inputValue(), "100");
    await slider.fill("40");
    assert.equal(await page.locator("video").evaluate((v) => Math.round(v.volume * 100)), 40);
    await page.getByRole("button", { name: "Mute audio", exact: true }).click();
    assert.equal(await page.locator("video").evaluate((v) => v.muted), true);
    await page.getByRole("button", { name: "Unmute audio", exact: true }).click();
    assert.equal(await page.locator("video").evaluate((v) => v.muted), false);
    assert.equal(await page.locator("video").evaluate((v) => Math.round(v.volume * 100)), 40);
    await page.keyboard.press("Escape");

    const stage = page.getByRole("application", { name: "Game input" });
    await stage.focus();
    assert.equal(
      await stage.evaluate((el) => getComputedStyle(el).outlineStyle),
      "none",
      "focused display stage must not show focus outline",
    );
    await page.keyboard.down("KeyW");
    await page.keyboard.press("Control+Alt+Home");
    assert.equal(
      await page
        .getByRole("button", { name: "Close stream" })
        .evaluate((el) => el === document.activeElement),
      true,
    );
    await page.keyboard.up("KeyW");
    await until(() => page.evaluate(() => window.__input.some((v) => v.type === "releaseAll")));
    await page.getByRole("button", { name: "Fullscreen", exact: true }).click();
    await until(() => page.evaluate(() => !!document.fullscreenElement));
    await page.locator(".viewer-fullscreen-hint").waitFor();
    assert.equal(await page.locator(".viewer-fullscreen-hint").textContent(), "Hold ESC");
    // Dropdowns must render inside the fullscreen element and remain interactive.
    await page.getByRole("button", { name: "Statistics", exact: true }).click();
    await page.getByRole("menuitemradio", { name: "Basic", exact: true }).click();
    const [statsHeight, hintHeight] = await Promise.all([
      page
        .locator(".viewer-stats-basic")
        .evaluate((el) => Math.round(el.getBoundingClientRect().height)),
      page
        .locator(".viewer-fullscreen-hint")
        .evaluate((el) => Math.round(el.getBoundingClientRect().height)),
    ]);
    assert.equal(hintHeight, statsHeight, "fullscreen hint must match basic stats height");
    await page.getByRole("button", { name: "Statistics", exact: true }).click();
    await page.getByRole("menuitemradio", { name: "None", exact: true }).click();
    await stage.focus();
    await page.keyboard.press("Control+Alt+Home");
    await until(() => page.evaluate(() => !document.fullscreenElement));
    await page.locator(".viewer-fullscreen-hint").waitFor({ state: "detached" });
    // Capture hint must not show outside relative mode; Gaming is first and default in localStorage.
    assert.equal(await page.locator(".viewer-capture-hint").count(), 0);
    assert.equal(
      await page.evaluate(() => JSON.parse(localStorage.getItem("inputSettings")).mouse),
      "gaming",
    );
    await page.getByRole("button", { name: "Input", exact: true }).click();
    await page.getByRole("menuitemradio", { name: "Relative", exact: true }).waitFor();
    const mouseItems = await page
      .getByRole("menuitemradio")
      .evaluateAll((els) => els.slice(0, 3).map((el) => el.textContent.trim()));
    assert.ok(mouseItems[0].startsWith("Gaming"), `expected Gaming first, got ${mouseItems[0]}`);
    assert.equal(mouseItems[1], "Absolute");
    assert.equal(mouseItems[2], "Relative");
    await page.getByRole("menuitemradio", { name: "Relative", exact: true }).click();
    await page.getByRole("menuitemradio", { name: "250 Hz", exact: true }).click();
    await page.keyboard.press("Escape");
    await page.locator(".viewer-capture-hint").waitFor();

    await page.getByRole("button", { name: "Stream settings", exact: true }).click();
    await page.getByRole("combobox", { name: "Frame rate" }).click();
    await page.getByRole("option", { name: "60 fps", exact: true }).click();
    await until(() => requests.some((r) => r.method() === "PATCH"));
    await page.keyboard.press("Escape");
    const second = await context.newPage();
    await second.goto(url + "/games");
    await second.getByRole("button", { name: "Resume stream", exact: true }).click();
    await second
      .getByRole("status")
      .filter({ hasText: /^connected$/ })
      .waitFor();
    // Saved audio, input, and stream settings persist into a new viewer tab.
    assert.equal(await second.locator("video").evaluate((v) => Math.round(v.volume * 100)), 40);
    assert.equal(
      await second.evaluate(
        () => JSON.parse(localStorage.getItem("kumori.viewerStreamSettings")).framerate,
      ),
      60,
    );
    assert.equal(
      await second.evaluate(() => JSON.parse(localStorage.getItem("inputSettings")).rateHz),
      250,
    );
    await second.locator(".viewer-capture-hint").waitFor();
    await second.getByRole("button", { name: "Input", exact: true }).click();
    await second.getByRole("menuitemradio", { name: "Absolute", exact: true }).click();
    await second.keyboard.press("Escape");
    assert.equal(await second.locator(".viewer-capture-hint").count(), 0);
    await page.getByText("This stream was opened in another viewer.", { exact: true }).waitFor();
    const offers = requests.filter((r) => r.url().endsWith("/offer")).length;
    await pause(300);
    assert.equal(
      requests.filter((r) => r.url().endsWith("/offer")).length,
      offers,
      "replaced viewers must not reclaim playback",
    );
    // A later failed workload poll must retain the stream's known terminal reason.
    let failedPolls = 0;
    await page.route("**/api/v1/workloads", async (route) => {
      const response = await route.fetch();
      const workloads = await response.json();
      failedPolls++;
      await route.fulfill({
        response,
        json: {
          ...workloads,
          workloads: workloads.workloads.map((workload) => ({
            ...workload,
            state: "failed",
            status: "failed",
            desired: "running",
            streamReady: false,
          })),
        },
      });
    });
    await page.bringToFront();
    await page.evaluate(() => window.dispatchEvent(new Event("focus")));
    await until(() => failedPolls >= 2);
    assert.equal(
      await page.getByText("This stream was opened in another viewer.", { exact: true }).count(),
      1,
    );
    await page.unroute("**/api/v1/workloads");
    await second.bringToFront();
    await page.getByRole("button", { name: "Close stream" }).click();
    await second
      .getByRole("status")
      .filter({ hasText: /^connected$/ })
      .waitFor();

    // Stats default to None; switching to Basic and Advanced updates the HUD (without Decoder).
    assert.equal(await second.locator(".viewer-stats-basic, .viewer-stats-advanced").count(), 0);
    await second.getByRole("button", { name: "Statistics", exact: true }).click();
    await second.getByRole("menuitemradio", { name: "Basic", exact: true }).click();
    await second.locator(".viewer-stats-basic").waitFor();
    await second.getByRole("button", { name: "Statistics", exact: true }).click();
    await second.getByRole("menuitemradio", { name: "Advanced", exact: true }).click();
    await second.locator(".viewer-stats-advanced").waitFor();
    assert.equal(
      await second.locator(".viewer-stats-advanced").getByText("Decoder").count(),
      0,
      "Decoder stat must be omitted",
    );
    await second.getByRole("button", { name: "Statistics", exact: true }).click();
    await second.getByRole("menuitemradio", { name: "None", exact: true }).click();
    assert.equal(await second.locator(".viewer-stats-basic, .viewer-stats-advanced").count(), 0);

    // Collapsing the pill shows the top handle and clicking it restores the pill.
    await second.getByRole("button", { name: "Hide controls", exact: true }).click();
    await second.getByRole("button", { name: "Show stream controls", exact: true }).click();
    await second.getByRole("button", { name: "Close stream" }).waitFor();

    for (const width of [390, 1280]) {
      await second.setViewportSize({ width, height: 850 });
      assert.equal(
        await second.evaluate(() => document.documentElement.scrollWidth <= innerWidth),
        true,
      );
      const scan = await new AxeBuilder({ page: second }).analyze();
      assert.deepEqual(
        scan.violations.map((v) => ({
          id: v.id,
          nodes: v.nodes.map((n) => ({ target: n.target, summary: n.failureSummary })),
        })),
        [],
      );
    }
    await second.getByRole("button", { name: "Close stream" }).click();
    assert.equal(new URL(second.url()).pathname, "/games", "Close must return to previous page");
    await until(() => requests.some((r) => r.method() === "DELETE"));
    await second.getByRole("button", { name: "Resume stream", exact: true }).click();
    await second
      .getByRole("status")
      .filter({ hasText: /^connected$/ })
      .waitFor();

    // Ordinary app navigation disposes playback, without a workload Stop.
    await second.goBack();
    await until(() => second.evaluate(() => window.__peers.every((p) => p.closed)));
    // Hold a successful answer past navigation, then replace it before delivering it.
    let releaseAnswer;
    let heldAnswer = false;
    const gate = new Promise((resolve) => {
      releaseAnswer = resolve;
    });
    let holdNext = true;
    await second.route("**/stream/offer", async (route) => {
      if (!holdNext) return route.continue();
      holdNext = false;
      const response = await route.fetch();
      heldAnswer = true;
      await gate;
      await route.fulfill({ response });
    });
    await second.getByRole("button", { name: "Resume stream", exact: true }).click();
    await until(() => heldAnswer);
    await second.getByRole("button", { name: "Close stream" }).click();
    await second.getByRole("button", { name: "Resume stream", exact: true }).click();
    await second
      .getByRole("status")
      .filter({ hasText: /^connected$/ })
      .waitFor();
    const deletes = requests.filter((r) => r.method() === "DELETE").length;
    releaseAnswer();
    await until(() => requests.filter((r) => r.method() === "DELETE").length > deletes);
    await second
      .getByRole("status")
      .filter({ hasText: /^connected$/ })
      .waitFor();
    await second.evaluate(() => window.dispatchEvent(new PageTransitionEvent("pagehide")));
    await until(() => second.evaluate(() => window.__peers.every((p) => p.closed)));
    await second.getByRole("button", { name: "Reconnect", exact: true }).click();
    await second
      .getByRole("status")
      .filter({ hasText: /^connected$/ })
      .waitFor();
    await second.getByRole("button", { name: "Close stream" }).click();
    await second.locator(".user-trigger").click();
    await second.getByRole("menuitem", { name: "Sign out" }).click();
    await second.getByRole("button", { name: "Sign in", exact: true }).waitFor();
    assert.equal(await second.evaluate(() => window.__peers.every((p) => p.closed)), true);

    // Revoke authentication outside the UI; polling/SSE must dispose the old viewer.
    await second.getByLabel("Username", { exact: true }).fill("alice");
    await second.getByLabel("Password", { exact: true }).fill("test-password-long-enough");
    await second.getByRole("button", { name: "Sign in", exact: true }).click();
    await second.getByRole("link", { name: "Play", exact: true }).click();
    await second.getByRole("button", { name: "Resume stream", exact: true }).click();
    await second
      .getByRole("status")
      .filter({ hasText: /^connected$/ })
      .waitFor();
    const session = await (await context.request.get(url + "/api/v1/auth/session")).json();
    const revoked = await context.request.post(url + "/api/v1/auth/logout", {
      headers: { "X-CSRF-Token": session.csrfToken, Origin: url },
      data: {},
    });
    assert.equal(revoked.status(), 204);
    await second.getByRole("button", { name: "Sign in", exact: true }).waitFor();
    assert.equal(await second.evaluate(() => window.__peers.every((p) => p.closed)), true);
    for (const request of requests) {
      const headers = await request.allHeaders();
      if (["POST", "PATCH", "DELETE"].includes(request.method()))
        assert.ok(headers["x-csrf-token"], request.url());
      if (request.url().endsWith("/events")) assert.equal(new URL(request.url()).search, "");
    }
    assert.deepEqual(errors, []);
  },
);
