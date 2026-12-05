import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import AxeBuilder from "@axe-core/playwright";
import { openPreview } from "../scripts/browser.mjs";

let preview;
before(async () => {
  preview = await openPreview();
});
after(async () => {
  await preview?.close();
});

test("static HTML explains the product and provides setup without JavaScript", async () => {
  const context = await preview.browser.newContext({ javaScriptEnabled: false });
  try {
    const page = await context.newPage();
    await page.goto(preview.url);
    assert.match(await page.locator("h1").innerText(), /Your cloud/);
    assert.match(await page.locator("#get-started").innerText(), /npm ci/);
    await page.getByRole("link", { name: "Find your setup" }).first().click();
    assert.equal(new URL(page.url()).hash, "#get-started");
  } finally {
    await context.close();
  }
});

test("gaming variant is prerendered independently and the general landing page stays intact", async () => {
  const context = await preview.browser.newContext({ javaScriptEnabled: false });
  try {
    const page = await context.newPage();
    await page.goto(`${preview.url}/gaming/`);
    assert.match(await page.title(), /Kumori Gaming/);
    assert.match(await page.locator("h1").innerText(), /Your games/);
    assert.equal(await page.getByRole("tab", { name: "Apps", exact: true }).count(), 0);
    assert.match(await page.locator("#get-started").innerText(), /gaming host/);
    assert.equal(await page.locator(".hardware-drawing").count(), 4);
    assert.equal(await page.locator(".cloud-scene img, .stream-tile figcaption").count(), 0);
    assert.equal(
      await page.getByRole("img", { name: "Minecraft gameplay", exact: true }).count(),
      1,
    );
    assert.doesNotMatch(
      await page.locator(".animated-gaming-hero").innerText(),
      /Gameplay streams|Gameplay credits|Kumori proxy|Your game hosts|illustrated game cloud|Pause animation/i,
    );
    await page.getByRole("link", { name: "Explore all of Kumori", exact: true }).click();
    assert.match(await page.locator("h1").innerText(), /Your cloud/);
    assert.doesNotMatch(await page.title(), /Gaming/);
  } finally {
    await context.close();
  }
});

test("gaming scene respects reduced motion and remains accessible in both themes", async () => {
  const context = await preview.browser.newContext({ reducedMotion: "reduce" });
  const page = await context.newPage();
  const errors = [];
  page.on("pageerror", (error) => errors.push(error.message));
  try {
    for (const width of [320, 390, 760, 1024, 1440]) {
      await page.setViewportSize({ width, height: 900 });
      await page.goto(`${preview.url}/gaming/`);
      await page.evaluate(() => document.fonts.ready);
      assert.equal(await page.locator(".stream-tile video").count(), 6);
      assert.equal(await page.locator(".network-wire").count(), 6);
      assert.equal(await page.locator(".cloud-scene button").count(), 0);
      assert.equal(
        await page
          .locator(".activity-light")
          .first()
          .evaluate((light) => getComputedStyle(light).animationName),
        "none",
      );
      const bounds = await page.locator(".cloud-scene").boundingBox();
      const heading = await page.locator(".animated-hero-heading").boundingBox();
      assert.ok(heading.y >= bounds.y + bounds.height, "Copy follows the diagram");
      assert.ok(Math.abs(heading.x + heading.width / 2 - width / 2) < 1, "Copy is centered");
      assert.equal(await page.locator(".network-particles").count(), 0);
      assert.equal(await page.locator(".stream-tile video[src]").count(), 0);
      for (const theme of ["light", "dark"]) {
        await page.evaluate((value) => {
          document.documentElement.dataset.theme = value;
        }, theme);
        assert.equal(
          await page.evaluate(() => document.documentElement.scrollWidth > innerWidth),
          false,
          `Gaming ${width}px ${theme}`,
        );
        const scan = await new AxeBuilder({ page })
          .withTags(["wcag2a", "wcag2aa", "wcag21aa"])
          .analyze();
        assert.deepEqual(
          scan.violations.map(({ id, nodes }) => ({
            id,
            targets: nodes.map(({ target }) => target),
          })),
          [],
          `Gaming ${width}px ${theme}`,
        );
      }
    }
    await page.getByRole("button", { name: "Does Kumori include the games?", exact: true }).click();
    assert.equal(
      await page
        .getByRole("button", { name: "Does Kumori include the games?", exact: true })
        .getAttribute("aria-expanded"),
      "false",
    );
    await page.getByRole("tab", { name: "A bigger cloud", exact: true }).click();
    await page.getByRole("heading", { name: "More games. One front desk.", exact: true }).waitFor();
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.evaluate(() => {
      document.documentElement.style.fontSize = "200%";
    });
    assert.equal(
      await page.evaluate(() => document.documentElement.scrollWidth > innerWidth),
      false,
      "Gaming enlarged text overflow",
    );
    assert.deepEqual(errors, []);
  } finally {
    await context.close();
  }
});

test("gameplay and particles follow live motion preferences, visibility, and scrolling", async () => {
  const context = await preview.browser.newContext({
    reducedMotion: "no-preference",
    viewport: { width: 1440, height: 1000 },
  });
  const page = await context.newPage();
  const waitForPlayback = () =>
    page.waitForFunction(() =>
      [...document.querySelectorAll(".stream-tile video")].every(
        (video) => video.readyState >= 2 && !video.paused && video.currentTime > 0.1,
      ),
    );
  const waitForPause = () =>
    page.waitForFunction(() =>
      [...document.querySelectorAll(".stream-tile video")].every((video) => video.paused),
    );
  try {
    await page.goto(`${preview.url}/gaming/`);
    await waitForPlayback();
    assert.equal(await page.locator("animateMotion").count(), 12);
    assert.equal(
      await page
        .locator("animateMotion")
        .evaluateAll((animations) =>
          animations.every((animation) => parseFloat(animation.getAttribute("dur")) < 2),
        ),
      true,
    );
    await page.emulateMedia({ reducedMotion: "reduce" });
    await waitForPause();
    assert.equal(await page.locator(".stream-tile video[src]").count(), 0);
    assert.equal(await page.locator("animateMotion").count(), 0);
    assert.equal(
      await page
        .locator(".activity-light")
        .first()
        .evaluate((light) => getComputedStyle(light).animationName),
      "none",
    );
    await page.emulateMedia({ reducedMotion: "no-preference" });
    await waitForPlayback();
    assert.equal(await page.locator("animateMotion").count(), 12);
    await page.evaluate(() => {
      Object.defineProperty(document, "hidden", { value: true, configurable: true });
      document.dispatchEvent(new Event("visibilitychange"));
    });
    await waitForPause();
    assert.equal(
      await page.locator(".cloud-network").evaluate((svg) => svg.animationsPaused()),
      true,
    );
    assert.equal(
      await page
        .locator(".activity-light")
        .first()
        .evaluate((light) => getComputedStyle(light).animationPlayState),
      "paused",
    );
    const times = await page
      .locator(".stream-tile video")
      .evaluateAll((videos) => videos.map((video) => video.currentTime));
    await page.waitForTimeout(200);
    assert.deepEqual(
      await page
        .locator(".stream-tile video")
        .evaluateAll((videos) => videos.map((video) => video.currentTime)),
      times,
    );
    await page.evaluate(() => {
      delete document.hidden;
      document.dispatchEvent(new Event("visibilitychange"));
    });
    await waitForPlayback();
    assert.equal(
      await page.locator(".cloud-network").evaluate((svg) => svg.animationsPaused()),
      false,
    );
    await page.locator("#get-started").scrollIntoViewIfNeeded();
    await waitForPause();
    await page.locator(".cloud-scene").scrollIntoViewIfNeeded();
    await waitForPlayback();
  } finally {
    await context.close();
  }
});

test("resource tabs support keyboard selection and deployment choices keep their own state", async () => {
  const page = await preview.browser.newPage();
  const errors = [];
  page.on("pageerror", (error) => errors.push(error.message));
  try {
    await page.goto(preview.url);
    const desktops = page.getByRole("tab", { name: "Desktops", exact: true });
    await desktops.focus();
    await page.keyboard.press("ArrowRight");
    assert.equal(
      await page.getByRole("tab", { name: "Apps", exact: true }).getAttribute("aria-selected"),
      "true",
    );
    assert.equal(
      await page.getByRole("heading", { name: "Creative workspace", exact: true }).isVisible(),
      true,
    );
    await page.keyboard.press("End");
    assert.equal(
      await page.getByRole("heading", { name: "Game night", exact: true }).isVisible(),
      true,
    );
    await page.getByRole("tab", { name: "A bigger cloud", exact: true }).click();
    assert.equal(
      await page
        .getByRole("heading", { name: "More hosts. One front desk.", exact: true })
        .isVisible(),
      true,
    );
    assert.equal(
      await page.getByRole("tab", { name: "Games", exact: true }).getAttribute("aria-selected"),
      "true",
    );
    assert.deepEqual(errors, []);
  } finally {
    await page.close();
  }
});

test("disclosures expose state and theme choice survives a reload", async () => {
  const context = await preview.browser.newContext();
  try {
    const page = await context.newPage();
    await page.goto(preview.url);
    const question = page.getByRole("button", {
      name: "Can I connect from outside my home?",
      exact: true,
    });
    await question.click();
    assert.equal(await question.getAttribute("aria-expanded"), "true");
    await question.press("Enter");
    assert.equal(await question.getAttribute("aria-expanded"), "false");
    await page.getByRole("button", { name: "Switch to dark mode", exact: true }).click();
    await page.reload();
    await page.getByRole("button", { name: "Switch to light mode", exact: true }).waitFor();
    await page.waitForFunction(() => document.documentElement.dataset.theme === "dark");
    assert.equal(await page.locator("html").getAttribute("data-theme"), "dark");
    await page.getByRole("button", { name: "Switch to light mode", exact: true }).click();
    await page.waitForFunction(() => document.documentElement.dataset.theme === "light");
    assert.equal(await page.locator("html").getAttribute("data-theme"), "light");
  } finally {
    await context.close();
  }
});

test("clipboard failure offers manual recovery and success confirms the copied commands", async () => {
  const page = await preview.browser.newPage();
  try {
    await page.goto(preview.url);
    await page.evaluate(() =>
      Object.defineProperty(navigator, "clipboard", {
        configurable: true,
        value: {
          writeText: async () => {
            throw new Error("Denied");
          },
        },
      }),
    );
    await page.getByRole("button", { name: "Copy", exact: true }).click();
    assert.match(await page.getByRole("status").innerText(), /copy it manually/);
    await page.evaluate(() =>
      Object.defineProperty(navigator, "clipboard", {
        configurable: true,
        value: {
          writeText: async (text) => {
            window.copiedCommand = text;
          },
        },
      }),
    );
    await page.getByRole("button", { name: "Copy", exact: true }).click();
    await page.getByRole("button", { name: "Copied", exact: true }).waitFor();
    assert.equal(
      await page.evaluate(() => window.copiedCommand),
      "cd web-stream-client\nnpm ci\nnpm run dev",
    );
  } finally {
    await page.close();
  }
});

test("theme controls work when browser storage is unavailable", async () => {
  const context = await preview.browser.newContext();
  try {
    await context.addInitScript(() =>
      Object.defineProperty(window, "localStorage", {
        get() {
          throw new Error("Storage blocked");
        },
      }),
    );
    const page = await context.newPage();
    await page.goto(preview.url);
    await page.getByRole("button", { name: "Switch to dark mode", exact: true }).click();
    await page.waitForFunction(() => document.documentElement.dataset.theme === "dark");
    assert.equal(await page.locator("html").getAttribute("data-theme"), "dark");
    await page.getByRole("button", { name: "Switch to light mode", exact: true }).click();
    await page.waitForFunction(() => document.documentElement.dataset.theme === "light");
    assert.equal(await page.locator("html").getAttribute("data-theme"), "light");
  } finally {
    await context.close();
  }
});

test("both themes reflow and remain accessible across narrow and desktop widths", async () => {
  const context = await preview.browser.newContext({ reducedMotion: "reduce" });
  const page = await context.newPage();
  try {
    for (const width of [320, 390, 760, 1024, 1440]) {
      await page.setViewportSize({ width, height: 900 });
      await page.goto(preview.url);
      await page.evaluate(() => document.fonts.ready);
      for (const theme of ["light", "dark"]) {
        await page.evaluate((value) => {
          document.documentElement.dataset.theme = value;
        }, theme);
        assert.equal(
          await page.evaluate(() => document.documentElement.scrollWidth > innerWidth),
          false,
          `Overflow at ${width}px in ${theme}`,
        );
        const scan = await new AxeBuilder({ page })
          .withTags(["wcag2a", "wcag2aa", "wcag21aa"])
          .analyze();
        assert.deepEqual(
          scan.violations.map(({ id, nodes }) => ({
            id,
            targets: nodes.map(({ target }) => target),
          })),
          [],
          `${width}px ${theme}`,
        );
        if (width === 390 || width === 1440) {
          for (const name of ["Apps", "Games", "A bigger cloud"]) {
            await page.getByRole("tab", { name, exact: true }).click();
            assert.equal(
              await page.evaluate(() => document.documentElement.scrollWidth > innerWidth),
              false,
              `${name} overflows at ${width}px in ${theme}`,
            );
            const stateScan = await new AxeBuilder({ page })
              .withTags(["wcag2a", "wcag2aa", "wcag21aa"])
              .analyze();
            assert.deepEqual(
              stateScan.violations.map(({ id }) => id),
              [],
              `${name} ${width}px ${theme}`,
            );
          }
          await page.getByRole("tab", { name: "Desktops", exact: true }).click();
          await page.getByRole("tab", { name: "Direct streaming", exact: true }).click();
        }
      }
    }
    assert.equal(
      await page
        .locator(".route-track > span")
        .evaluate((element) => getComputedStyle(element).animationName),
      "none",
    );
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.evaluate(() => {
      document.documentElement.style.fontSize = "200%";
    });
    assert.equal(
      await page.evaluate(() => document.documentElement.scrollWidth > innerWidth),
      false,
      "Text at 200% overflows",
    );
  } finally {
    await context.close();
  }
});
