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
  await page.getByRole("heading", { name: "Library", exact: true }).waitFor();
}
const pause = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
async function scanAccessibility(page) {
  // Contrast during an entrance fade is not the final rendered contrast.
  await page.evaluate(async () => {
    await document.fonts.ready;
    await Promise.all(
      document
        .getAnimations()
        .filter((animation) => {
          const timing = animation.effect?.getComputedTiming();
          return timing && Number.isFinite(timing.endTime);
        })
        .map((animation) => animation.finished.catch(() => {})),
    );
  });
  return new AxeBuilder({ page }).analyze();
}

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
    await page.getByRole("heading", { name: "OpenArena", exact: true }).first().waitFor();
    await page.getByRole("button", { name: "Focus game search" }).click();
    assert.equal(
      await page
        .getByRole("searchbox", { name: "Search games" })
        .evaluate((el) => el === document.activeElement),
      true,
    );
    await page.getByRole("searchbox", { name: "Search games" }).blur();
    const homeArt = await page.locator(".shelf-hero > .cover").boundingBox();
    await page.keyboard.press("/");
    const searchBox = page.getByRole("searchbox", { name: "Search games" });
    assert.equal(await searchBox.evaluate((el) => el === document.activeElement), true);
    await page.keyboard.type("OpenArena/");
    assert.equal(await searchBox.inputValue(), "OpenArena/");
    await searchBox.fill("OpenArena");
    await searchBox.fill("");
    await until(() =>
      page
        .locator(".cover img")
        .evaluateAll(
          (imgs) => imgs.length > 0 && imgs.every((img) => img.complete && img.naturalWidth > 0),
        ),
    );
    assert.equal(await page.getByRole("link", { name: "Administration", exact: true }).count(), 0);
    const scan = await scanAccessibility(page);
    assert.deepEqual(
      scan.violations.map((v) => ({ id: v.id, nodes: v.nodes.map((n) => n.target) })),
      [],
    );
    await page.screenshot({ path: path.join(output, "library-light.png"), fullPage: true });
    await page.getByRole("button", { name: "Open details for OpenArena", exact: true }).click();
    const detailArt = await page.locator(".detail-banner > .cover").boundingBox();
    assert.equal(detailArt.height, homeArt.height);
    assert.equal(detailArt.width, homeArt.width);
    const tracks = await page
      .locator(".header-inner, .detail-columns, .game-detail > .freshness")
      .evaluateAll((elements) =>
        elements.map((element) => {
          const rect = element.getBoundingClientRect();
          return { x: rect.x, width: rect.width };
        }),
      );
    assert.deepEqual(tracks[1], tracks[0]);
    assert.deepEqual(tracks[2], tracks[0]);
    await page.getByRole("button", { name: "Custom", exact: true }).click();
    await page.getByLabel("Width", { exact: true }).fill("");
    assert.equal(await page.getByLabel("Width", { exact: true }).inputValue(), "");
    await page.getByLabel("Width", { exact: true }).fill("1600");
    await page.getByLabel("Height", { exact: true }).fill("900");
    const detailScan = await scanAccessibility(page);
    assert.deepEqual(
      detailScan.violations.map((v) => ({
        id: v.id,
        nodes: v.nodes.map((n) => ({ target: n.target, summary: n.failureSummary })),
      })),
      [],
    );
    await page.getByRole("button", { name: "60 default", exact: true }).click();
    await page.getByRole("button", { name: "Play game", exact: true }).click();
    await page.getByRole("heading", { name: "OpenArena", exact: true }).first().waitFor();
    await until(async () => (await page.getByText("Running", { exact: true }).count()) > 0);
    await page.getByText("1600 × 900 · 60 FPS", { exact: true }).first().waitFor();
    await page.reload();
    await page.getByRole("heading", { name: "OpenArena", exact: true }).first().waitFor();
    await page.getByText("Running", { exact: true }).first().waitFor();
    await page.getByRole("button", { name: "Stop game", exact: true }).click();
    await page.getByRole("button", { name: "Keep running" }).click();
    assert.equal(await page.getByRole("dialog").count(), 0);
  });
  await t.test("version changes warn before reusing retained saves", async () => {
    const versionContext = await browser.newContext();
    const versionPage = await versionContext.newPage();
    await versionPage.route("**/api/v1/workloads", (route) =>
      route.fulfill({
        json: {
          workloads: [
            {
              workloadId: "old-version",
              softwareId: "openarena",
              softwareVersion: "previous-version",
              desired: "stopped",
              status: "stopped",
              state: "stopped",
              createdAt: new Date().toISOString(),
              stale: false,
              streamReady: false,
            },
          ],
        },
      }),
    );
    try {
      await login(versionPage, url);
      await versionPage.goto(url + "/games/openarena");
      await versionPage
        .getByText(/shares your existing saves from version previous-version/)
        .waitFor();
      assert.equal(
        await versionPage.getByRole("button", { name: "Play game", exact: true }).isEnabled(),
        true,
      );
    } finally {
      await versionContext.close();
    }
  });
  await t.test("another active game blocks launch and links to its stop controls", async () => {
    const limitedContext = await browser.newContext();
    const limitedPage = await limitedContext.newPage();
    let state = "running";
    await limitedPage.route("**/api/v1/catalog", async (route) => {
      const response = await route.fetch();
      const catalog = await response.json();
      catalog.games.push({
        ...catalog.games.find((game) => game.softwareId === "openarena"),
        softwareId: "second-game",
        softwareName: "Second Game",
      });
      await route.fulfill({ response, json: catalog });
    });
    await limitedPage.route("**/api/v1/workloads", (route) =>
      route.fulfill({
        json: {
          workloads: [
            {
              workloadId: "active-game",
              softwareId: "openarena",
              desired: state === "stopping" ? "stopped" : "running",
              status: state === "stopping" ? "pendingStop" : state,
              state,
              createdAt: new Date().toISOString(),
              stale: false,
              streamReady: false,
            },
          ],
        },
      }),
    );
    try {
      await login(limitedPage, url);
      await limitedPage.goto(url + "/games/second-game");
      const launch = limitedPage.getByRole("button", { name: "Play game", exact: true });
      const notice = limitedPage
        .getByRole("status")
        .filter({ hasText: "OpenArena is currently active" });
      await notice.waitFor();
      assert.equal(await launch.isDisabled(), true);
      await notice.getByRole("button", { name: "View or stop OpenArena", exact: true }).click();
      await limitedPage.getByRole("button", { name: "Stop game", exact: true }).waitFor();
      assert.equal(new URL(limitedPage.url()).pathname, "/games/openarena");
      const stoppingNotice = limitedPage.getByRole("status").filter({
        hasText: "OpenArena is stopping. Wait for it to finish before starting another game.",
      });
      for (state of ["preparing", "starting", "running", "stopping", "stopped", "failed"]) {
        await limitedPage.goto(url + "/games/second-game");
        await launch.waitFor();
        await until(
          async () => (await launch.isDisabled()) === !["stopped", "failed"].includes(state),
        );
        assert.equal(await stoppingNotice.count(), state === "stopping" ? 1 : 0);
        if (state === "stopping") {
          assert.equal(
            await stoppingNotice
              .getByRole("button", { name: "View OpenArena", exact: true })
              .count(),
            1,
          );
        } else if (["stopped", "failed"].includes(state)) {
          assert.equal(await notice.count(), 0);
        }
      }
    } finally {
      await limitedContext.close();
    }
  });
  await t.test("preparing survives reload and keeps Stop available", async () => {
    await page.route("**/api/v1/workloads", async (route) => {
      const response = await route.fetch();
      const body = await response.json();
      body.workloads = body.workloads.map((workload) => ({
        ...workload,
        state: "preparing",
        streamReady: false,
      }));
      await route.fulfill({ response, json: body });
    });
    await page.reload();
    await page.getByText("Preparing", { exact: true }).first().waitFor();
    await page.getByRole("button", { name: "Stop game", exact: true }).click();
    await page.getByRole("button", { name: "Keep running" }).click();
    await page.unroute("**/api/v1/workloads");
    await page.reload();
    await page.getByText("Running", { exact: true }).first().waitFor();
  });
  await t.test("two-user isolation and operator route guard", async () => {
    const bob = await browser.newContext();
    const bobPage = await bob.newPage();
    await login(bobPage, url, "bobby");
    assert.equal(await bobPage.getByRole("button", { name: "Resume stream" }).count(), 0);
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
    await page.getByRole("button", { name: "Stop game", exact: true }).click();
    await page.getByRole("dialog").getByRole("button", { name: "Stop game", exact: true }).click();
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
    await page.reload();
    await page.getByText("Stopped", { exact: true }).waitFor();
  });
  await t.test("responsive themes, keyboard and session expiry", async () => {
    await page.goto(url);
    await page.getByRole("heading", { name: "Library", exact: true }).waitFor();
    await page.getByRole("button", { name: /dark theme|dark mode|Switch to dark/i }).click();
    await page.waitForFunction(
      () =>
        document.documentElement.dataset.theme === "dark" &&
        document.documentElement.dataset.themeTransition === undefined,
    );
    const darkScan = await scanAccessibility(page);
    assert.deepEqual(
      darkScan.violations.map((v) => v.id),
      [],
    );
    await page.screenshot({ path: path.join(output, "library-dark.png"), fullPage: true });
    await page.setViewportSize({ width: 390, height: 844 });
    await page.screenshot({ path: path.join(output, "library-mobile.png"), fullPage: true });
    const mobileScan = await scanAccessibility(page);
    assert.deepEqual(
      mobileScan.violations.map((v) => v.id),
      [],
    );
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
    for (const width of [390, 820, 1100]) {
      await page.setViewportSize({ width, height: 844 });
      await page.waitForFunction(() => document.querySelector(".shelf-view[data-compact]"));
      await page.keyboard.press("/");
      assert.equal(
        await page
          .getByRole("searchbox", { name: "Search games" })
          .evaluate((el) => el === document.activeElement),
        true,
      );
      await page.getByRole("searchbox", { name: "Search games" }).blur();
      // Extend only the fixture DOM so a small real catalog can exercise sticky scrolling.
      await page.evaluate(() => {
        const grid = document.querySelector(".game-grid");
        for (let index = 0; index < 24; index++) {
          const slot = grid.firstElementChild.cloneNode(true);
          slot.dataset.scrollFixture = "true";
          grid.append(slot);
        }
        window.scrollTo(0, 650);
      });
      await page.waitForFunction(() => {
        const header = document.querySelector(".site-header").getBoundingClientRect();
        const controls = document.querySelector(".library-heading").getBoundingClientRect();
        return (
          window.scrollY >= 649 &&
          Math.abs(header.top) < 1 &&
          Math.abs(controls.top - header.bottom) < 2
        );
      });
      assert.ok(
        await page
          .locator(".compact-library-title")
          .evaluate((el) => el.getBoundingClientRect().bottom < 0),
      );
      assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
      await page.screenshot({ path: path.join(output, `library-sticky-${width}.png`) });
      await page.evaluate(() => {
        document.querySelectorAll("[data-scroll-fixture]").forEach((el) => el.remove());
        window.scrollTo(0, 0);
      });
    }
    await page.setViewportSize({ width: 390, height: 844 });
    await page.getByRole("button", { name: "Open details for OpenArena", exact: true }).click();
    await page.getByRole("button", { name: "Play game", exact: true }).waitFor();
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
    await page.keyboard.press("Escape");
    await page.getByRole("heading", { name: "Library", exact: true }).waitFor();
    await page.route("**/api/v1/workloads", (route) =>
      route.fulfill({ status: 401, json: { error: "Sign in" } }),
    );
    // Polling may consume the injected 401 before the Refresh click is actionable.
    await page.evaluate(() => {
      window.dispatchEvent(new Event("focus"));
    });
    await page.getByRole("button", { name: "Sign in", exact: true }).waitFor();
    await page.unroute("**/api/v1/workloads");
    await page.setViewportSize({ width: 1440, height: 1000 });
  });
  await t.test("administrator account lifecycle and observations", async () => {
    await context.clearCookies();
    await login(page, url, "operator");
    await page.locator(".user-trigger").click();
    await page.getByRole("menuitem", { name: "Administration", exact: true }).click();
    await page.getByRole("heading", { name: "Overview", exact: true }).waitFor();
    await page.getByRole("heading", { name: "CPU", exact: true }).waitFor();
    await page.getByRole("menu").waitFor({ state: "detached" });
    const overviewScan = await scanAccessibility(page);
    assert.deepEqual(
      overviewScan.violations.map((v) => ({
        id: v.id,
        nodes: v.nodes.map((n) => ({ target: n.target, summary: n.failureSummary })),
      })),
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
    await row.getByRole("button", { name: "Actions for charlie" }).click();
    await page.getByRole("menuitem", { name: "Reset password", exact: true }).click();
    await page.getByLabel("New password").fill(password + "2");
    await page
      .getByRole("dialog")
      .getByRole("button", { name: "Reset password", exact: true })
      .click();
    await page.getByRole("dialog").waitFor({ state: "detached" });
    await row.getByRole("button", { name: "Actions for charlie" }).click();
    await page.getByRole("menuitem", { name: "Disable", exact: true }).click();
    await page.getByRole("button", { name: "Disable account", exact: true }).click();
    await row.getByText("Player · Disabled", { exact: true }).waitFor();
    const self = page
      .locator(".account-row")
      .filter({ has: page.getByRole("heading", { name: "operator", exact: true }) });
    await self.getByRole("button", { name: "Actions for operator" }).click();
    await page.getByRole("menuitem", { name: "Make player", exact: true }).click();
    await page
      .getByRole("dialog")
      .getByRole("button", { name: "Make player", exact: true })
      .click();
    await page.getByText("retain at least one enabled administrator").waitFor();
    await page.keyboard.press("Escape");
    await page.screenshot({ path: path.join(output, "admin-accounts.png"), fullPage: true });
    await page.getByRole("link", { name: "Sessions", exact: true }).click();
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
    await page.getByRole("link", { name: "Backend", exact: true }).click();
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
      await freshPage.locator(".user-trigger").click();
      await freshPage.getByRole("menuitem", { name: "Administration", exact: true }).click();
      await freshPage.getByRole("link", { name: "Backend", exact: true }).click();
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
