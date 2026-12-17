import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { mkdir } from "node:fs/promises";
import path from "node:path";
import { createInterface } from "node:readline";
import { test } from "node:test";
import { chromium } from "playwright";
import AxeBuilder from "@axe-core/playwright";

const password = "test-password-long-enough";
const output = path.resolve("playwright-output");
async function login(page, url, user = "alice") {
  await page.goto(url);
  await page.getByLabel("Username", { exact: true }).fill(user);
  await page.getByLabel("Password", { exact: true }).fill(password);
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await page.getByRole("heading", { name: "Your library" }).waitFor();
}
const pause = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
async function until(fn, timeout = 10000) {
  const end = Date.now() + timeout;
  while (Date.now() < end) {
    if (await fn()) return;
    await pause(100);
  }
  throw new Error("Condition timed out");
}

test("front-desk browser flows against real HTTP/WSS", { timeout: 180000 }, async (t) => {
  await mkdir(output, { recursive: true });
  const child = spawn(
    "go",
    ["test", "-run", "^TestBrowserFixtureServer$", "-timeout", "4m", "-v", "./internal/server"],
    {
      env: { ...process.env, KUMORI_UI_FIXTURE: "1" },
      detached: true,
      stdio: ["ignore", "pipe", "pipe"],
    },
  );
  let transcript = "";
  child.stderr.on("data", (data) => {
    transcript += data;
  });
  const lines = createInterface({ input: child.stdout });
  const url = await new Promise((resolve, reject) => {
    const timeout = setTimeout(
      () => reject(new Error("Fixture did not start: " + transcript)),
      45000,
    );
    lines.on("line", (line) => {
      transcript += line + "\n";
      if (line.startsWith("KUMORI_UI_URL=")) {
        clearTimeout(timeout);
        resolve(line.slice("KUMORI_UI_URL=".length));
      }
    });
    child.on("exit", (code) => {
      clearTimeout(timeout);
      reject(new Error(`Fixture exited ${code}: ${transcript}`));
    });
  });
  const browser = await chromium.launch({
    ...(process.env.KUMORI_BROWSER_PATH ? { executablePath: process.env.KUMORI_BROWSER_PATH } : {}),
    headless: true,
    args: ["--no-sandbox"],
  });
  t.after(async () => {
    await browser.close();
    lines.close();
    process.kill(-child.pid, "SIGTERM");
  });
  const context = await browser.newContext({ viewport: { width: 1440, height: 1000 } });
  const page = await context.newPage();
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await t.test("player library, accessibility and display launch", async () => {
    await page.goto(url);
    await page.screenshot({ path: path.join(output, "login-light.png"), fullPage: true });
    await login(page, url);
    await page.getByRole("heading", { name: "OpenArena", exact: true }).waitFor();
    await until(() =>
      page
        .locator(".cover img")
        .evaluateAll(
          (imgs) => imgs.length > 0 && imgs.every((img) => img.complete && img.naturalWidth > 0),
        ),
    );
    assert.equal(await page.getByRole("link", { name: "Administration", exact: true }).count(), 0);
    const scan = await new AxeBuilder({ page }).analyze();
    assert.deepEqual(
      scan.violations.map((v) => ({ id: v.id, nodes: v.nodes.map((n) => n.target) })),
      [],
    );
    await page.screenshot({ path: path.join(output, "library-light.png"), fullPage: true });
    await page.getByRole("button", { name: "Launch", exact: true }).click();
    await page.getByLabel("Frame rate").fill("45");
    await page.getByRole("button", { name: "Launch game", exact: true }).click();
    await page.getByRole("heading", { name: "My games", exact: true }).waitFor();
    await until(async () => (await page.getByText("Running", { exact: true }).count()) > 0);
    await page.getByText("1280 × 720 · 45 FPS", { exact: true }).waitFor();
    await page.getByRole("link", { name: "Open local viewer", exact: true }).waitFor();
    assert.equal(
      await page.getByRole("link", { name: "Open local viewer", exact: true }).getAttribute("href"),
      "http://127.0.0.1:5198/?localAgent=127.0.0.1%3A45678",
    );
    await page.reload();
    await page.getByRole("heading", { name: "My games", exact: true }).waitFor();
    await page.getByText("Running", { exact: true }).waitFor();
    await page.getByRole("button", { name: "Stop", exact: true }).click();
    await page.getByRole("button", { name: "Keep running" }).click();
    assert.equal(await page.getByRole("dialog").count(), 0);
  });
  await t.test("two-user isolation and operator route guard", async () => {
    const bob = await browser.newContext();
    const bobPage = await bob.newPage();
    await login(bobPage, url, "bobby");
    await bobPage.getByRole("link", { name: "My games", exact: true }).click();
    await bobPage.getByRole("heading", { name: "Nothing running" }).waitFor();
    await bobPage.goto(url + "/admin/accounts");
    await bobPage.getByRole("heading", { name: "Administrator access required" }).waitFor();
    await bob.close();
  });
  await t.test("stale state and explicit retry after lost response", async () => {
    await page.route("**/api/v1/workloads", (route) =>
      route.fulfill({ status: 503, json: { error: "Temporary outage" } }),
    );
    await page.getByRole("button", { name: "Refresh", exact: true }).click();
    await page.getByText(/Showing the last available information/).waitFor();
    await page.unroute("**/api/v1/workloads");
    await page.getByRole("button", { name: "Refresh", exact: true }).click();
    let key;
    let writes = 0;
    await page.route("**/api/v1/workloads/*/stop", async (route) => {
      writes++;
      key = route.request().headers()["idempotency-key"];
      await route.fetch();
      await route.abort("failed");
    });
    await page.getByRole("button", { name: "Stop", exact: true }).click();
    await page.getByRole("button", { name: "Stop game", exact: true }).click();
    await page
      .getByRole("alert")
      .getByText(/Could not reach the front desk/)
      .waitFor();
    await page.getByRole("button", { name: "Close", exact: true }).click();
    await page.unroute("**/api/v1/workloads/*/stop");
    const retriedKeys = [];
    const observeRetry = (request) => {
      if (request.method() === "POST" && request.url().endsWith("/stop"))
        retriedKeys.push(request.headers()["idempotency-key"]);
    };
    page.on("request", observeRetry);
    await page.getByRole("button", { name: "Retry same request" }).click();
    await until(
      async () => (await page.getByRole("button", { name: "Retry same request" }).count()) === 0,
    );
    page.off("request", observeRetry);
    assert.deepEqual(retriedKeys, [key]);
    assert.equal(writes, 1);
    await page.getByRole("button", { name: /Completed launches/ }).click();
    await page.getByText("Stopped", { exact: true }).waitFor();
  });
  await t.test("responsive themes, keyboard and session expiry", async () => {
    await page.goto(url);
    await page.getByRole("heading", { name: "Your library" }).waitFor();
    await page.getByRole("button", { name: /dark theme|dark mode|Switch to dark/i }).click();
    await page.waitForFunction(
      () =>
        document.documentElement.dataset.theme === "dark" &&
        document.documentElement.dataset.themeTransition === undefined,
    );
    const darkScan = await new AxeBuilder({ page }).analyze();
    assert.deepEqual(
      darkScan.violations.map((v) => v.id),
      [],
    );
    await page.screenshot({ path: path.join(output, "library-dark.png"), fullPage: true });
    await page.setViewportSize({ width: 390, height: 844 });
    await page.screenshot({ path: path.join(output, "library-mobile.png"), fullPage: true });
    const mobileScan = await new AxeBuilder({ page }).analyze();
    assert.deepEqual(
      mobileScan.violations.map((v) => v.id),
      [],
    );
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
    await page.getByRole("button", { name: "Launch", exact: true }).click();
    await page.keyboard.press("Escape");
    assert.equal(await page.getByRole("dialog").count(), 0);
    await page.route("**/api/v1/workloads", (route) =>
      route.fulfill({ status: 401, json: { error: "Sign in" } }),
    );
    await page.getByRole("link", { name: "My games", exact: true }).click();
    await page.getByRole("button", { name: "Sign in", exact: true }).waitFor();
    await page.unroute("**/api/v1/workloads");
    await page.setViewportSize({ width: 1440, height: 1000 });
  });
  await t.test("administrator account lifecycle and observations", async () => {
    await context.clearCookies();
    await login(page, url, "operator");
    await page.getByRole("link", { name: "Administration", exact: true }).click();
    await page.getByRole("heading", { name: "Overview", exact: true }).waitFor();
    await page.getByRole("heading", { name: "CPU", exact: true }).waitFor();
    const overviewScan = await new AxeBuilder({ page }).analyze();
    assert.deepEqual(
      overviewScan.violations.map((v) => v.id),
      [],
    );
    await page.screenshot({ path: path.join(output, "admin-overview.png"), fullPage: true });
    await page.route("**/api/v1/admin/authority", async (route) => {
      const response = await route.fetch();
      const value = await response.json();
      value.observation.report.playerStorage = {
        totalBytes: 0,
        availableBytes: 0,
        error: "Unavailable",
      };
      await route.fulfill({ response, json: value });
    });
    await page.getByRole("button", { name: "Refresh", exact: true }).click();
    await page.getByText("Storage measurements unavailable", { exact: true }).waitFor();
    assert.equal(await page.getByText("0.0 GiB free / 0.0 GiB", { exact: true }).count(), 0);
    await page.unroute("**/api/v1/admin/authority");
    await page.getByRole("link", { name: "Accounts", exact: true }).click();
    await page.getByRole("button", { name: "Create account", exact: true }).click();
    await page.getByRole("dialog").getByLabel("Username", { exact: true }).fill("charlie");
    await page.getByRole("dialog").getByLabel("Password", { exact: true }).fill(password);
    await page.getByRole("checkbox", { name: "Adopt an existing player ID" }).check();
    await page.getByLabel("Existing player ID", { exact: true }).fill("existing-local-player");
    await page
      .getByRole("dialog")
      .getByRole("button", { name: "Create account", exact: true })
      .click();
    await page.getByRole("heading", { name: "charlie", exact: true }).waitFor();
    const row = page
      .locator(".account-row")
      .filter({ has: page.getByRole("heading", { name: "charlie", exact: true }) });
    await row.getByRole("button", { name: "Reset password" }).click();
    await page.getByLabel("New password").fill(password + "2");
    await page
      .getByRole("dialog")
      .getByRole("button", { name: "Reset password", exact: true })
      .click();
    await page.getByRole("dialog").waitFor({ state: "detached" });
    await row.getByRole("button", { name: "Disable", exact: true }).click();
    await page.getByRole("button", { name: "Disable account", exact: true }).click();
    await row.getByText("Player · Disabled", { exact: true }).waitFor();
    const self = page
      .locator(".account-row")
      .filter({ has: page.getByRole("heading", { name: "operator", exact: true }) });
    await self.getByRole("button", { name: "Make player" }).click();
    await page
      .getByRole("dialog")
      .getByRole("button", { name: "Make player", exact: true })
      .click();
    await page.getByText("retain at least one enabled administrator").waitFor();
    await page.keyboard.press("Escape");
    await page.screenshot({ path: path.join(output, "admin-accounts.png"), fullPage: true });
    await page.getByRole("link", { name: "Workloads", exact: true }).click();
    await page.getByRole("button", { name: "Details", exact: true }).first().click();
    await page.getByRole("heading", { name: "Workload details" }).waitFor();
    await page.keyboard.press("Escape");
    await page.getByLabel("Game to launch", { exact: true }).selectOption("openarena");
    await page.getByRole("button", { name: "Launch for account", exact: true }).click();
    await page.getByLabel("Account", { exact: true }).selectOption({ label: "bobby" });
    await page.getByRole("button", { name: "Launch game", exact: true }).click();
    const bobWorkload = page.locator(".workload-row").filter({ hasText: "bobby" });
    await bobWorkload.getByText("bobby · Running", { exact: true }).waitFor();
    await bobWorkload.getByRole("button", { name: "Stop", exact: true }).click();
    await page.getByRole("dialog").getByRole("button", { name: "Stop game", exact: true }).click();
    await bobWorkload.getByText("bobby · Stopped", { exact: true }).waitFor();
    await page.getByRole("link", { name: "Execution backend", exact: true }).click();
    await page.getByRole("button", { name: "Rotate credential" }).click();
    await page
      .getByRole("dialog")
      .getByRole("button", { name: "Rotate credential", exact: true })
      .click();
    await page.getByLabel("Backend token").waitFor();
    const token = await page.getByLabel("Backend token").inputValue();
    assert.equal(token.length, 64);
    assert.equal(
      await page.evaluate(
        (token) =>
          JSON.stringify(localStorage).includes(token) ||
          JSON.stringify(sessionStorage).includes(token),
        token,
      ),
      false,
    );
    await page.keyboard.press("Escape");
    assert.equal(await page.getByLabel("Backend token").count(), 0);
  });
  await t.test("initial enrollment and one-time credential", async () => {
    const fixture = spawn(
      "go",
      ["test", "-run", "^TestBrowserFixtureServer$", "-timeout", "2m", "-v", "./internal/server"],
      {
        env: { ...process.env, KUMORI_UI_FIXTURE: "1", KUMORI_UI_NO_AUTHORITY: "1" },
        detached: true,
        stdio: ["ignore", "pipe", "pipe"],
      },
    );
    const reader = createInterface({ input: fixture.stdout });
    try {
      const freshURL = await new Promise((resolve, reject) => {
        const timer = setTimeout(
          () => reject(new Error("Enrollment fixture did not start")),
          30000,
        );
        reader.on("line", (line) => {
          if (line.startsWith("KUMORI_UI_URL=")) {
            clearTimeout(timer);
            resolve(line.slice(14));
          }
        });
      });
      const fresh = await browser.newContext();
      const freshPage = await fresh.newPage();
      await login(freshPage, freshURL, "operator");
      await freshPage.getByRole("link", { name: "Administration", exact: true }).click();
      await freshPage.getByRole("link", { name: "Execution backend", exact: true }).click();
      await freshPage.getByRole("button", { name: "Enroll backend", exact: true }).click();
      await freshPage.getByLabel("Authority ID", { exact: true }).fill("local-node");
      await freshPage.getByLabel("State ID", { exact: true }).fill("persistent-state");
      await freshPage
        .getByRole("dialog")
        .getByRole("button", { name: "Enroll backend", exact: true })
        .click();
      assert.equal((await freshPage.getByLabel("Backend token").inputValue()).length, 64);
      await freshPage.getByLabel("Front desk ID").waitFor();
      await freshPage.keyboard.press("Escape");
      await freshPage.getByRole("heading", { name: "local-node", exact: true }).waitFor();
      assert.equal(
        await freshPage.getByRole("button", { name: "Enroll backend", exact: true }).count(),
        0,
      );
      await fresh.close();
    } finally {
      reader.close();
      process.kill(-fixture.pid, "SIGTERM");
    }
  });
  assert.deepEqual(errors, []);
});
