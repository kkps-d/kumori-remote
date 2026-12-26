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
    await page.setViewportSize({ width: 1440, height: 600 });
    await page.evaluate(() => window.scrollTo({ top: 120, behavior: "instant" }));
    await page.locator(".site-header[data-docked]").waitFor();
    const scan = await scanAccessibility(page);
    assert.deepEqual(
      scan.violations.map((v) => ({ id: v.id, nodes: v.nodes.map((n) => n.target) })),
      [],
    );
    await page.setViewportSize({ width: 1440, height: 1000 });
    await page.evaluate(() => window.scrollTo({ top: 0, behavior: "instant" }));
    await page.locator(".site-header--overlay").waitFor();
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
    await page.getByRole("dialog").waitFor({ state: "detached" });
  });
  await t.test("compact lobby directory and member details", async () => {
    const lobbyBrowser = await chromium.launch({
      ...(process.env.KUMORI_BROWSER_PATH
        ? { executablePath: process.env.KUMORI_BROWSER_PATH }
        : {}),
      args: ["--no-sandbox"],
      ignoreDefaultArgs: ["--hide-scrollbars"],
    });
    const lobbyContext = await lobbyBrowser.newContext({
      viewport: { width: 1100, height: 800 },
      permissions: ["clipboard-read", "clipboard-write"],
    });
    try {
      const lobbyPage = await lobbyContext.newPage();
      const birchwood = {
        name: "Birchwood",
        code: "A1C-2BD",
        memberCount: 16,
        passwordRequired: true,
      };
      const afterHours = {
        name: "After Hours",
        code: "Q7M-4K2",
        memberCount: 1,
        passwordRequired: false,
      };
      const extraRooms = Array.from({ length: 18 }, (_, index) => ({
        ...afterHours,
        name: `Room ${index}`,
        code: `TST-${String(index).padStart(3, "0")}`,
      }));
      const players = [
        "alice",
        "bobby",
        ...Array.from({ length: 14 }, (_, index) => `player-${index}`),
      ];
      await lobbyPage.route("**/api/v1/lobbies", (route) =>
        route.fulfill({
          json: {
            enabled: true,
            lobbies: [afterHours, birchwood, ...extraRooms],
            membership: { ...birchwood, members: players, ready: true, leaving: false },
          },
        }),
      );
      await login(lobbyPage, url);
      await lobbyPage.getByRole("link", { name: "Lobbies", exact: true }).click();
      const directory = lobbyPage.getByRole("list", { name: "Lobby directory" });
      const ownRoom = directory.getByRole("button", { name: /Birchwood 16 players/ });
      const otherRoom = directory.getByRole("button", { name: /After Hours 1 player/ });
      const details = lobbyPage.getByRole("region", { name: "Birchwood" });
      const members = details.getByRole("list", { name: "Lobby members" });
      await members.getByText("bobby", { exact: true }).waitFor();
      assert.equal(await ownRoom.getAttribute("aria-current"), "true");
      assert.equal(await members.getByText("You", { exact: true }).count(), 1);
      assert.equal(await details.getByRole("button", { name: "Go to Play" }).count(), 0);
      await details.getByRole("button", { name: "Copy code" }).click();
      await details.getByText("Lobby code copied.", { exact: true }).waitFor();
      assert.equal(await lobbyPage.evaluate(() => navigator.clipboard.readText()), "A1C-2BD");
      const directoryBox = await directory.boundingBox();
      assert((await details.boundingBox()).x > directoryBox.x + directoryBox.width);

      await otherRoom.click();
      await lobbyPage.getByRole("heading", { name: "After Hours", exact: true }).waitFor();
      assert.equal(await lobbyPage.getByRole("list", { name: "Lobby members" }).count(), 0);
      await lobbyPage.getByText("Join this lobby to see who’s in it.", { exact: true }).waitFor();
      const search = lobbyPage.getByRole("searchbox", { name: "Find a lobby by name or code" });
      assert.equal(await search.locator("..").locator("svg[aria-hidden=true]").count(), 1);
      const directoryWidth = await directory.evaluate((list) => {
        if (list.offsetWidth === list.clientWidth) {
          throw new Error("The directory should reserve space for a classic scrollbar.");
        }
        return list.clientWidth;
      });
      async function checkDirectoryAlignment() {
        const searchBox = await search.boundingBox();
        const roomBox = await ownRoom.boundingBox();
        assert.equal(searchBox.x, roomBox.x);
        assert.equal(searchBox.width, roomBox.width);
      }
      await checkDirectoryAlignment();
      await search.fill("a1c-2bd");
      await members.getByText("bobby", { exact: true }).waitFor();
      assert.equal(await otherRoom.count(), 0);
      assert.deepEqual(
        await directory.evaluate((list) => ({
          width: list.clientWidth,
          overflowing: list.scrollHeight > list.clientHeight,
        })),
        { width: directoryWidth, overflowing: false },
      );

      await checkDirectoryAlignment();
      await search.clear();
      await ownRoom.click();
      for (const viewport of [
        { width: 1100, height: 600 },
        { width: 390, height: 700 },
      ]) {
        await lobbyPage.setViewportSize(viewport);
        await checkDirectoryAlignment();
        await directory.evaluate((pane) => {
          pane.scrollTop = 0;
        });
        await details.evaluate((pane) => {
          pane.scrollTop = 0;
        });
        const currentDirectory = await directory.boundingBox();
        const currentDetails = await details.boundingBox();
        if (viewport.width === 390) assert(currentDetails.y > currentDirectory.y);

        await directory.hover();
        await lobbyPage.mouse.wheel(0, 1000);
        await until(async () => await directory.evaluate((pane) => pane.scrollTop > 0));
        assert.equal(await details.evaluate((pane) => pane.scrollTop), 0);

        await details.hover();
        await lobbyPage.mouse.wheel(0, 1000);
        await until(async () => await details.evaluate((pane) => pane.scrollTop > 0));
        const documentHeight = await lobbyPage.evaluate(
          () => document.scrollingElement.scrollHeight,
        );
        assert.equal(documentHeight, viewport.height);
        assert.equal(await lobbyPage.evaluate(() => window.scrollY), 0);
      }
    } finally {
      await lobbyBrowser.close();
    }
  });
  await t.test("lobby join and leave stay consistent through a stale poll", async () => {
    const lobbyContext = await browser.newContext();
    try {
      const lobbyPage = await lobbyContext.newPage();
      lobbyPage.setDefaultTimeout(10000);
      const room = { name: "Birchwood", code: "A1C-2BD", memberCount: 0, passwordRequired: false };
      const empty = { enabled: true, lobbies: [room], membership: null };
      const occupied = { ...room, memberCount: 1 };
      const joining = {
        enabled: true,
        lobbies: [occupied],
        membership: { ...occupied, members: ["alice"], ready: false, leaving: false },
      };
      const departing = {
        ...empty,
        membership: { ...room, members: [], ready: false, leaving: true },
      };
      const staleStarted = Promise.withResolvers();
      const releaseStale = Promise.withResolvers();
      const releaseLeave = Promise.withResolvers();
      let response = empty;
      let reads = 0;
      await lobbyPage.route("**/api/v1/lobbies", async (route) => {
        if (++reads === 2) {
          staleStarted.resolve();
          await releaseStale.promise;
          await route.fulfill({ json: empty });
          return;
        }
        await route.fulfill({ json: response });
      });
      await lobbyPage.route("**/api/v1/lobbies/join", async (route) => {
        response = joining;
        await route.fulfill({ json: response });
      });
      await lobbyPage.route("**/api/v1/lobbies/leave", async (route) => {
        await releaseLeave.promise;
        response = departing;
        await route.fulfill({ json: response });
      });

      await login(lobbyPage, url);
      await lobbyPage.getByRole("link", { name: "Lobbies", exact: true }).click();
      const create = lobbyPage.getByRole("button", { name: "Create lobby", exact: true });
      const join = lobbyPage.getByRole("button", { name: "Join lobby", exact: true });
      const roomDetails = lobbyPage.getByRole("region", { name: "Birchwood" });
      await roomDetails.getByRole("heading", { name: "No players", exact: true }).waitFor();
      assert.equal(await roomDetails.getByRole("button", { name: "Copy code A1C-2BD" }).count(), 1);
      await until(() => create.isEnabled());
      await staleStarted.promise;
      await join.click();
      await roomDetails.getByText("Preparing lobby network…", { exact: true }).waitFor();
      assert.equal(await create.isDisabled(), true);
      await create.locator("..").hover();
      await lobbyPage
        .getByRole("tooltip")
        .filter({ hasText: "Leave your current lobby before creating another." })
        .waitFor();
      const avatar = roomDetails
        .getByRole("list", { name: "Lobby members" })
        .locator('li > span[aria-hidden="true"]');
      assert.equal((await avatar.boundingBox()).width, 40);

      const staleReply = lobbyPage.waitForResponse(
        async (reply) =>
          reply.url().endsWith("/api/v1/lobbies") && (await reply.json()).membership === null,
      );
      releaseStale.resolve();
      await staleReply;
      await until(async () => reads >= 3);
      assert.equal(await join.count(), 0);
      await roomDetails.getByRole("button", { name: "Leave lobby", exact: true }).click();
      await roomDetails.getByText("Leaving lobby…", { exact: true }).waitFor();
      assert.equal(await join.count(), 0);
      releaseLeave.resolve();
      await roomDetails.getByRole("heading", { name: "No players", exact: true }).waitFor();
      assert.equal(await join.count(), 0);
      response = empty;
      await join.waitFor();
      assert.equal(await create.isEnabled(), true);
    } finally {
      await lobbyContext.close();
    }
  });
  await t.test("library pagination and mobile avatar menu", async () => {
    const libraryContext = await browser.newContext({ viewport: { width: 390, height: 844 } });
    const libraryPage = await libraryContext.newPage();
    await libraryPage.route("**/api/v1/catalog", async (route) => {
      const response = await route.fetch();
      const catalog = await response.json();
      await route.fulfill({
        json: {
          games: Array.from({ length: 35 }, (_, index) => ({
            ...catalog.games[0],
            softwareId: `mock-${index}`,
            softwareName: `Mock game ${index + 1}`,
            description: "Pagination fixture",
          })),
        },
      });
    });
    await libraryPage.route("**/api/v1/workloads", (route) =>
      route.fulfill({ json: { workloads: [] } }),
    );
    try {
      await login(libraryPage, url);
      for (const width of [390, 820, 1100]) {
        await libraryPage.setViewportSize({ width, height: 844 });
        await libraryPage.evaluate(() => window.scrollTo({ top: 0, behavior: "instant" }));
        await libraryPage.locator(".site-header--overlay").waitFor();
        await libraryPage.evaluate(() => {
          const marker = document.querySelector(".library-heading");
          const header = document.querySelector(".site-header");
          window.scrollTo({
            top:
              marker.getBoundingClientRect().top +
              window.scrollY -
              header.getBoundingClientRect().height +
              80,
            behavior: "instant",
          });
        });
        await libraryPage.locator(".site-header[data-docked]").waitFor();
        const position = await libraryPage
          .locator(".library-sticky-controls")
          .evaluate((controls) => {
            const header = document.querySelector(".site-header").getBoundingClientRect();
            return {
              top: header.top,
              gap: Math.abs(controls.getBoundingClientRect().top - header.bottom),
            };
          });
        assert.ok(Math.abs(position.top) < 1 && position.gap < 2);
        await libraryPage.screenshot({ path: path.join(output, `library-docked-${width}.png`) });
        await libraryPage.evaluate(() => window.scrollTo({ top: 0, behavior: "instant" }));
        await libraryPage.locator(".site-header--overlay").waitFor();
      }
      await libraryPage.setViewportSize({ width: 390, height: 844 });
      const progress = [];
      for (const offset of [0, 60, 120]) {
        await libraryPage.evaluate((top) => window.scrollTo({ top, behavior: "instant" }), offset);
        await libraryPage.waitForFunction(
          (expected) =>
            Number(
              document
                .querySelector(".site-header")
                .style.getPropertyValue("--library-header-progress"),
            ) === expected,
          offset / 120,
        );
        await libraryPage.mouse.move(0, 843);
        const themeButton = libraryPage.getByRole("button", {
          name: /Switch to (dark|light) mode/,
        });
        assert.equal(
          await themeButton.evaluate((button) => getComputedStyle(button).backgroundColor),
          "rgba(0, 0, 0, 0)",
        );
        assert.equal(
          await themeButton.evaluate((button) => getComputedStyle(button).borderTopColor),
          "rgba(0, 0, 0, 0)",
        );
        progress.push(
          await libraryPage.locator(".site-header").evaluate((header) => ({
            top: header.getBoundingClientRect().top,
            height: header.getBoundingClientRect().height,
            background: getComputedStyle(header).backgroundColor,
          })),
        );
      }
      assert.ok(progress.every((item) => item.top === 0 && item.height === progress[0].height));
      assert.equal(new Set(progress.map((item) => item.background)).size, 3);
      await libraryPage.waitForFunction(() => {
        const header = document.querySelector(".site-header");
        return (
          !header.classList.contains("site-header--overlay") &&
          getComputedStyle(header).backgroundColor === "rgb(243, 243, 243)"
        );
      });
      await libraryPage.screenshot({ path: path.join(output, "library-themed-header-light.png") });
      await libraryPage
        .getByRole("button", { name: /dark theme|dark mode|Switch to dark/i })
        .click();
      await libraryPage.waitForFunction(
        () =>
          document.documentElement.dataset.theme === "dark" &&
          !document.documentElement.dataset.themeTransition,
      );
      assert.equal(
        await libraryPage
          .locator(".site-header")
          .evaluate((header) => getComputedStyle(header).backgroundColor),
        "rgb(36, 36, 36)",
      );
      await libraryPage.screenshot({ path: path.join(output, "library-themed-header-dark.png") });
      await libraryPage
        .getByRole("button", { name: /light theme|light mode|Switch to light/i })
        .click();
      await libraryPage.waitForFunction(
        () =>
          document.documentElement.dataset.theme !== "dark" &&
          !document.documentElement.dataset.themeTransition,
      );

      for (const width of [1440, 1920]) {
        await libraryPage.setViewportSize({ width, height: 1000 });
        const desktopProgress = [];
        for (const offset of [0, 60, 120]) {
          await libraryPage.evaluate(
            (top) => window.scrollTo({ top, behavior: "instant" }),
            offset,
          );
          await libraryPage.waitForFunction(
            (expected) =>
              Number(
                document
                  .querySelector(".site-header")
                  .style.getPropertyValue("--library-header-progress"),
              ) === expected,
            offset / 120,
          );
          desktopProgress.push(
            await libraryPage.locator(".site-header").evaluate((header) => ({
              top: header.getBoundingClientRect().top,
              height: header.getBoundingClientRect().height,
              background: getComputedStyle(header).backgroundColor,
            })),
          );
        }
        assert.ok(
          desktopProgress.every(
            (item) => item.top === 0 && item.height === desktopProgress[0].height,
          ),
        );
        assert.equal(new Set(desktopProgress.map((item) => item.background)).size, 3);
        assert.equal(await libraryPage.locator(".header-search input").isVisible(), true);
        assert.equal(await libraryPage.locator(".library-search").count(), 0);
        await libraryPage.keyboard.press("/");
        assert.equal(
          await libraryPage
            .locator(".header-search input")
            .evaluate((input) => input === document.activeElement),
          true,
        );
        await libraryPage.locator(".header-search input").blur();
        const desktopScan = await scanAccessibility(libraryPage);
        assert.deepEqual(
          desktopScan.violations.map((violation) => violation.id),
          [],
        );
        await libraryPage.screenshot({
          path: path.join(output, `library-sticky-desktop-${width}.png`),
        });
      }
      await libraryPage.setViewportSize({ width: 390, height: 844 });
      const count = () => libraryPage.locator(".game-grid .game").count();
      const pagination = libraryPage.getByRole("navigation", { name: "Library pagination" });
      await until(async () => (await count()) === 12);
      assert.equal(await count(), 12);
      assert.equal(
        await pagination.getByRole("button", { name: "Previous page" }).isDisabled(),
        true,
      );
      await pagination.getByRole("button", { name: "Next page" }).click();
      await pagination.getByText("Page 2 of 3").waitFor();
      assert.equal(await count(), 12);
      await pagination.getByRole("button", { name: "Next page" }).click();
      await pagination.getByText("Page 3 of 3").waitFor();
      assert.equal(await count(), 11);
      assert.equal(await pagination.getByRole("button", { name: "Next page" }).isDisabled(), true);
      await pagination.getByRole("button", { name: "Previous page" }).click();
      await pagination.getByText("Page 2 of 3").waitFor();
      await libraryPage.getByRole("searchbox", { name: "Search games" }).fill("Mock game 35");
      await until(async () => (await count()) === 1);
      assert.equal(await pagination.count(), 0);
      await libraryPage.getByRole("searchbox", { name: "Search games" }).fill("");
      await pagination.getByText("Page 1 of 3").waitFor();
      await pagination.getByRole("button", { name: "Next page" }).click();
      await libraryPage.getByRole("button", { name: "Recently played", exact: true }).click();
      await libraryPage.getByRole("heading", { name: "No recently played games" }).waitFor();
      assert.equal(await pagination.count(), 0);
      await libraryPage.getByRole("button", { name: "All", exact: true }).click();
      await pagination.getByText("Page 1 of 3").waitFor();
      assert.equal(await libraryPage.locator(".user-trigger-name").isVisible(), false);
      assert.equal(await libraryPage.locator(".user-trigger > svg").isVisible(), false);
      await libraryPage.getByRole("button", { name: "AL alice account menu" }).click();
      await libraryPage.getByRole("menuitem", { name: "Sign out" }).waitFor();
      assert.equal(
        await libraryPage
          .locator(".user-menu-header")
          .getByText("alice", { exact: true })
          .isVisible(),
        true,
      );
      await libraryPage.keyboard.press("Escape");
      await libraryPage.evaluate(() => window.scrollTo({ top: 200, behavior: "instant" }));
      await libraryPage.locator(".site-header[data-docked]").waitFor();
      const scan = await scanAccessibility(libraryPage);
      assert.deepEqual(
        scan.violations.map((violation) => ({
          id: violation.id,
          nodes: violation.nodes.map((node) => ({
            target: node.target,
            summary: node.failureSummary,
          })),
        })),
        [],
      );
      await libraryPage.screenshot({
        path: path.join(output, "library-pagination-mobile.png"),
        fullPage: true,
      });
      await libraryPage.setViewportSize({ width: 1440, height: 1000 });
      await until(async () => (await count()) === 20);
      await pagination.getByText("Page 1 of 2").waitFor();
      assert.equal(await libraryPage.locator(".library-title small").count(), 0);
      assert.equal(await libraryPage.locator(".user-trigger-name").isVisible(), true);
      await libraryPage.screenshot({
        path: path.join(output, "library-pagination-desktop.png"),
        fullPage: true,
      });
    } finally {
      await libraryContext.close();
    }
  });
  await t.test(
    "details show only the five newest sessions while retaining older active controls",
    async () => {
      const historyContext = await browser.newContext();
      const historyPage = await historyContext.newPage();
      await historyPage.route("**/api/v1/workloads", (route) =>
        route.fulfill({
          json: {
            workloads: Array.from({ length: 8 }, (_, index) => ({
              workloadId: `history-${index}`,
              softwareId: "openarena",
              softwareVersion: "v1",
              state: index === 0 ? "running" : "stopped",
              status: index === 0 ? "running" : "stopped",
              desired: index === 0 ? "running" : "stopped",
              stale: false,
              streamReady: true,
              createdAt: new Date(Date.UTC(2026, 0, index + 1)).toISOString(),
              updatedAt: new Date(Date.UTC(2026, 0, index + 1, 1)).toISOString(),
              display: { width: 1280 + index, height: 720, fps: 60 },
            })),
          },
        }),
      );
      try {
        await login(historyPage, url);
        assert.equal(
          await historyPage.locator(".shelf-hero").getByText("Saves kept on stop").count(),
          0,
        );
        await historyPage.goto(url + "/games/openarena");
        await historyPage.locator(".recent-sessions tbody tr").first().waitFor();
        assert.equal(await historyPage.locator(".recent-sessions tbody tr").count(), 5);
        assert.deepEqual(
          await historyPage.locator(".recent-sessions tbody tr td:nth-child(3)").allTextContents(),
          [7, 6, 5, 4, 3].map((index) => `${1280 + index} × 720 · 60 FPS`),
        );
        assert.equal(
          await historyPage.getByRole("button", { name: "Stop game", exact: true }).isVisible(),
          true,
        );
        await historyPage.screenshot({
          path: path.join(output, "details-history-light.png"),
          fullPage: true,
        });
      } finally {
        await historyContext.close();
      }
    },
  );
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
  await t.test("another active game blocks launch and can be stopped directly", async () => {
    const limitedContext = await browser.newContext();
    const limitedPage = await limitedContext.newPage();
    let state = "running";
    await limitedPage.route("**/api/v1/workloads/active-game/stop", (route) => {
      state = "stopping";
      return route.fulfill({ status: 202, json: {} });
    });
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
        .filter({ hasText: "Please stop OpenArena first before starting another game." });
      await notice.waitFor();
      assert.equal(await launch.isDisabled(), true);
      assert.equal(
        await notice.evaluate((element) => getComputedStyle(element).flexDirection),
        "column",
      );
      await notice.getByRole("button", { name: "Stop OpenArena", exact: true }).click();
      await limitedPage.getByRole("button", { name: "Stopping OpenArena…", exact: true }).waitFor();
      assert.equal(new URL(limitedPage.url()).pathname, "/games/second-game");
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
              .getByRole("button", { name: "Stopping OpenArena…", exact: true })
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
    await page.getByText("Active session · Preparing", { exact: true }).waitFor();
    await page.getByRole("button", { name: "Stop game", exact: true }).click();
    const dialog = page.getByRole("dialog");
    const close = dialog.getByRole("button", { name: "Close", exact: true });
    const closeOffset = await close.evaluate((button) => {
      const dialog = button.closest('[role="dialog"]').getBoundingClientRect();
      const rect = button.getBoundingClientRect();
      return [rect.left - dialog.left, rect.top - dialog.top];
    });
    assert.deepEqual(closeOffset, [8, 8]);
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
      await page.evaluate(() => window.scrollTo({ top: 0, behavior: "instant" }));
      await page.locator(".site-header--overlay").waitFor();
      const heroLayout = await page.locator(".shelf-hero").evaluate((hero) => {
        const art = hero.querySelector(":scope > .cover").getBoundingClientRect();
        const bounds = hero.getBoundingClientRect();
        const header = document.querySelector(".site-header").getBoundingClientRect();
        const title = hero.querySelector("h1").getBoundingClientRect();
        return {
          fullWidth: Math.abs(art.width - bounds.width) < 1,
          titleBelowHeader: title.top >= header.bottom,
        };
      });
      assert.deepEqual(heroLayout, { fullWidth: true, titleBelowHeader: true });
      const searchOrder = await page.locator(".library-search").evaluate((search) => {
        const filters = document.querySelector(".filters").getBoundingClientRect();
        return search.getBoundingClientRect().top >= filters.bottom;
      });
      assert.ok(searchOrder);
      assert.equal(await page.locator(".library-search kbd").count(), 0);
      if (width <= 700) {
        assert.ok(
          await page
            .locator(".shelf-hero")
            .evaluate((hero) => hero.getBoundingClientRect().height < 430),
        );
        assert.equal(await page.locator(".library-search kbd").isVisible(), false);
      }
      await page.keyboard.press("/");
      assert.equal(
        await page
          .getByRole("searchbox", { name: "Search games" })
          .evaluate((el) => el === document.activeElement),
        width > 700,
      );
      await page.getByRole("searchbox", { name: "Search games" }).blur();
      assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
      await page.screenshot({ path: path.join(output, `library-hero-${width}.png`) });
    }
    await page.setViewportSize({ width: 390, height: 844 });
    await page.getByRole("button", { name: "Open details for OpenArena", exact: true }).click();
    await page.getByRole("button", { name: "Play game", exact: true }).waitFor();
    for (const width of [390, 820]) {
      await page.setViewportSize({ width, height: 844 });
      assert.ok(
        await page
          .locator(".launch-card")
          .evaluate(
            (card) =>
              card.getBoundingClientRect().bottom <=
              document.querySelector(".recent-sessions").getBoundingClientRect().top,
          ),
      );
    }
    await page.setViewportSize({ width: 390, height: 844 });
    const mobileDetailsScan = await scanAccessibility(page);
    assert.deepEqual(
      mobileDetailsScan.violations.map((violation) => violation.id),
      [],
    );
    await page.screenshot({
      path: path.join(output, "details-mobile-card-order.png"),
      fullPage: true,
    });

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
    await page.getByLabel("Backend token").waitFor({ state: "detached" });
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
