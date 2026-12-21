import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { createInterface } from "node:readline";
import { test } from "node:test";
import { chromium } from "playwright";

const password = "test-password-long-enough";
async function signIn(page, user) {
  await page.getByLabel("Username", { exact: true }).fill(user);
  await page.getByLabel("Password", { exact: true }).fill(password);
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await page.getByRole("heading", { name: "Library", exact: true }).waitFor();
}

test(
  "session and credential recovery against disposable real HTTP/WSS",
  { timeout: 90000 },
  async (t) => {
    const fixture = spawn(
      "go",
      ["test", "-run", "^TestBrowserFixtureServer$", "-timeout", "2m", "-v", "./internal/server"],
      {
        env: { ...process.env, KUMORI_UI_FIXTURE: "1" },
        detached: true,
        stdio: ["ignore", "pipe", "pipe"],
      },
    );
    t.after(() => {
      if (fixture.exitCode === null) process.kill(-fixture.pid, "SIGTERM");
    });
    let log = "";
    fixture.stderr.on("data", (value) => {
      log += value;
    });
    const lines = createInterface({ input: fixture.stdout });
    t.after(() => lines.close());
    const url = await new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error(log)), 30000);
      lines.on("line", (line) => {
        log += line + "\n";
        if (line.startsWith("KUMORI_UI_URL=")) {
          clearTimeout(timer);
          resolve(line.slice(14));
        }
      });
      fixture.on("exit", (code) => {
        clearTimeout(timer);
        reject(new Error(`fixture ${code}: ${log}`));
      });
    });
    const browser = await chromium.launch({
      headless: true,
      args: ["--no-sandbox"],
      ...(process.env.KUMORI_BROWSER_PATH
        ? { executablePath: process.env.KUMORI_BROWSER_PATH }
        : {}),
    });
    t.after(() => browser.close());

    await t.test("old-login 401 cannot expire a replacement login", async () => {
      const context = await browser.newContext();
      try {
        const page = await context.newPage();
        await page.goto(url);
        await signIn(page, "alice");
        let held;
        let release;
        const gate = new Promise((resolve) => {
          release = resolve;
        });
        await page.route("**/api/v1/workloads", async (route) => {
          if (held) return route.continue();
          held = route;
          await gate;
          await route.fulfill({ status: 401, json: { error: "Old login expired" } });
        });
        const pending = page.waitForRequest("**/api/v1/workloads");
        await page.getByRole("button", { name: "Refresh", exact: true }).click();
        await pending;
        await page.locator(".user-trigger").click();
        await page.getByRole("menuitem", { name: "Sign out", exact: true }).click();
        await signIn(page, "alice");
        await page.evaluate(() => {
          window.__expiryCount = 0;
          window.addEventListener("session-expired", () => window.__expiryCount++);
        });
        const response = page.waitForResponse((response) => response.status() === 401);
        release();
        await response;
        await page.waitForTimeout(200);
        assert.equal(await page.evaluate(() => window.__expiryCount), 0);
        assert.equal(await page.getByRole("heading", { name: "Library", exact: true }).count(), 1);
        // The current login's 401 must still trigger expiry.
        await page.unroute("**/api/v1/workloads");
        await page.route("**/api/v1/workloads", (route) =>
          route.fulfill({ status: 401, json: { error: "Expired" } }),
        );
        await page.getByRole("button", { name: "Refresh", exact: true }).click();
        await page.getByRole("button", { name: "Sign in", exact: true }).waitFor();
      } finally {
        await context.close();
      }
    });

    await t.test(
      "uncertain credential rotation recovers after reopen and fresh state",
      async () => {
        const context = await browser.newContext();
        try {
          const page = await context.newPage();
          await page.goto(url);
          await signIn(page, "operator");
          await page.locator(".user-trigger").click();
          await page.getByRole("menuitem", { name: "Administration", exact: true }).click();
          await page.getByRole("link", { name: "Backend", exact: true }).click();
          await page.route("**/api/v1/admin/authority/token", (route) => route.abort("failed"));
          await page.getByRole("button", { name: "Rotate credential", exact: true }).click();
          await page
            .getByRole("dialog")
            .getByRole("button", { name: "Rotate credential", exact: true })
            .click();
          await page
            .getByText("The credential may already have rotated.", { exact: false })
            .waitFor();
          assert.equal(
            await page
              .getByRole("dialog")
              .getByRole("button", { name: "Rotate credential", exact: true })
              .isDisabled(),
            true,
          );
          await page.getByRole("button", { name: "Cancel", exact: true }).click();
          await page.getByRole("dialog").waitFor({ state: "detached" });
          await page.unroute("**/api/v1/admin/authority/token");
          const fresh = page.waitForResponse(
            (response) =>
              response.url().endsWith("/api/v1/admin/authority") && response.status() === 200,
          );
          await page.getByRole("button", { name: "Rotate credential", exact: true }).click();
          await fresh;
          await page
            .getByRole("dialog")
            .getByRole("button", { name: "Rotate credential", exact: true })
            .click();
          await page.getByLabel("Backend token", { exact: true }).waitFor();
          assert.equal(
            (await page.getByLabel("Backend token", { exact: true }).inputValue()).length,
            64,
          );
        } finally {
          await context.close();
        }
      },
    );
  },
);
