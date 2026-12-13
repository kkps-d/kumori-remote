import assert from "node:assert/strict"
import { after, before, test } from "node:test"
import { spawn } from "node:child_process"
import { existsSync } from "node:fs"
import { mkdir } from "node:fs/promises"
import { setTimeout } from "node:timers/promises"
import { fileURLToPath } from "node:url"
import { chromium } from "playwright"
import AxeBuilder from "@axe-core/playwright"

const url = "http://127.0.0.1:5191"
const fixture = `${url}/tests/fixtures/viewer.html`
const screenshots = new URL("../../.impeccable/review/", import.meta.url)
let server
let browser

before(async () => {
  server = spawn(
    process.execPath,
    ["../node_modules/vite/bin/vite.js", "--host", "127.0.0.1", "--port", "5191", "--strictPort"],
    {
      cwd: new URL("../../", import.meta.url),
      stdio: ["ignore", "pipe", "pipe"],
    },
  )
  let output = ""
  server.stdout.on("data", (chunk) => {
    output += chunk
  })
  server.stderr.on("data", (chunk) => {
    output += chunk
  })
  let ready = false
  for (let attempt = 0; attempt < 80; attempt++) {
    if (server.exitCode !== null) throw new Error(output)
    try {
      if ((await fetch(url)).ok) {
        ready = true
        break
      }
    } catch {}
    await setTimeout(100)
  }
  assert.ok(ready, `Viewer server failed to start: ${output}`)
  const executablePath = [
    process.env.KUMORI_BROWSER_PATH,
    "/opt/google/chrome/chrome",
    "/usr/bin/chromium",
  ].find((path) => path && existsSync(path))
  browser = await chromium.launch({
    executablePath,
    headless: true,
    args: ["--no-sandbox", "--disable-dev-shm-usage"],
  })
  await mkdir(screenshots, { recursive: true })
})
after(async () => {
  await browser?.close()
  server?.kill()
})

async function assertAccessible(page) {
  const result = await new AxeBuilder({ page })
    .withTags(["wcag2a", "wcag2aa", "wcag21aa"])
    .analyze()
  assert.deepEqual(
    result.violations.map(({ id, nodes }) => ({ id, targets: nodes.map((node) => node.target) })),
    [],
  )
}
async function assertNoOverflow(page) {
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth), false)
}

test("connect page uses Cirrus, remembers theme, validates addresses and forgets recent devices", async () => {
  const context = await browser.newContext({ reducedMotion: "reduce" })
  try {
    await context.addInitScript(() => {
      const canvas = document.createElement("canvas")
      canvas.width = 320
      canvas.height = 180
      const drawing = canvas.getContext("2d")
      drawing.fillStyle = "#375765"
      drawing.fillRect(0, 0, 320, 180)
      drawing.fillStyle = "#f3f3f3"
      drawing.fillRect(40, 30, 240, 110)
      localStorage.setItem("lastAgentAddress", "192.168.1.20:8080")
      localStorage.setItem(
        "recentDevices",
        JSON.stringify([
          {
            address: "192.168.1.20:8080",
            lastConnectedAt: Date.now(),
            thumbnail: canvas.toDataURL(),
          },
          {
            address: "a-very-long-workstation-name.example.local:8080",
            lastConnectedAt: Date.now() - 86400000,
          },
        ]),
      )
    })
    const page = await context.newPage()
    const errors = []
    page.on("pageerror", (error) => errors.push(error.message))
    const failed = []
    page.on("response", (response) => {
      if (response.status() >= 400) failed.push(response.url())
    })
    await page.goto(url)
    await page.evaluate(() => document.fonts.ready)
    assert.equal(await page.title(), "Kumori — Web Stream Client")
    assert.equal(await page.getByRole("heading", { name: "Connect", exact: true }).count(), 1)
    assert.equal(await page.getByRole("button", { name: "Switch to dark mode" }).innerText(), "")
    await page.getByRole("button", { name: "Switch to dark mode" }).click()
    await page.reload()
    assert.equal(await page.locator("html").getAttribute("data-theme"), "dark")
    assert.equal(await page.getByRole("button", { name: "Switch to light mode" }).innerText(), "")
    await page.getByRole("button", { name: "Switch to light mode" }).click()
    for (const width of [320, 390, 760, 1024, 1440]) {
      await page.setViewportSize({ width, height: 900 })
      for (const theme of ["light", "dark"]) {
        if ((await page.locator("html").getAttribute("data-theme")) !== theme) {
          const label = theme === "dark" ? "Switch to dark mode" : "Switch to light mode"
          await page.getByRole("button", { name: label }).click()
        }
        await assertNoOverflow(page)
        const device = page.getByRole("button", {
          name: "Connect to 192.168.1.20:8080",
          exact: true,
        })
        assert.equal(await device.locator(".device-thumbnail").count(), 1)
        assert.equal(await device.locator(".device-description").count(), 1)
        const thumbnail = await device.locator(".device-thumbnail").boundingBox()
        assert.ok(thumbnail.width >= 112)
        assert.ok(thumbnail.height >= 63)
        assert.equal(
          await page
            .locator(".recent-device-list")
            .evaluate((element) => getComputedStyle(element).rowGap),
          "8px",
        )
        await assertAccessible(page)
        if (width === 390 || width === 1440)
          await page.screenshot({
            path: fileURLToPath(new URL(`connect-${width}-${theme}.png`, screenshots)),
            fullPage: true,
          })
      }
    }
    await page.getByLabel("Streamer agent address").fill("[invalid")
    await page.getByRole("button", { name: "Connect", exact: true }).click()
    assert.equal(
      await page.getByLabel("Streamer agent address").getAttribute("aria-invalid"),
      "true",
    )
    await page.getByLabel("Streamer agent address").fill("")
    assert.ok(await page.getByRole("button", { name: "Connect", exact: true }).isDisabled())
    await page.getByRole("button", { name: "Forget 192.168.1.20:8080", exact: true }).click()
    assert.equal(
      await page.getByRole("button", { name: "Connect to 192.168.1.20:8080", exact: true }).count(),
      0,
    )
    assert.deepEqual(errors, [])
    assert.deepEqual(failed, [])
  } finally {
    await context.close()
  }
})

test("viewer keeps all controls visible and the video fills the remaining viewport in both themes", async () => {
  const context = await browser.newContext({ reducedMotion: "reduce" })
  try {
    const page = await context.newPage()
    const errors = []
    page.on("pageerror", (error) => errors.push(error.message))
    await page.goto(fixture)
    await page.waitForFunction(() => document.querySelector("video")?.videoWidth === 1280)
    for (const width of [320, 390, 760, 1024, 1440]) {
      await page.setViewportSize({ width, height: 900 })
      for (const theme of ["light", "dark"]) {
        await page.evaluate((theme) => (document.documentElement.dataset.theme = theme), theme)
        for (const name of [
          "Input",
          "Send shortcut",
          "Stream settings",
          "Statistics",
          "Fullscreen",
          "Disconnect",
        ]) {
          assert.ok(await page.getByRole("button", { name, exact: true }).isVisible(), name)
        }
        await assertNoOverflow(page)
        const stage = await page.locator(".viewer-stage").boundingBox()
        const toolbar = await page.locator(".viewer-toolbar").boundingBox()
        assert.equal(toolbar.height, width <= 760 ? 72 : 40)
        assert.equal(stage.width, width)
        assert.equal(stage.y + stage.height, 900)
        await assertAccessible(page)
        if (width === 390 || width === 1440) {
          await page.screenshot({
            path: fileURLToPath(new URL(`viewer-${width}-${theme}.png`, screenshots)),
            fullPage: true,
          })
          await page.getByRole("button", { name: "Input", exact: true }).click()
          await assertAccessible(page)
          await page.screenshot({
            path: fileURLToPath(new URL(`input-menu-${width}-${theme}.png`, screenshots)),
            fullPage: true,
          })
          await page.keyboard.press("Escape")
        }
      }
    }
    assert.equal(await page.getByRole("button", { name: /more/i }).count(), 0)
    assert.deepEqual(errors, [])
  } finally {
    await context.close()
  }
})

test("top bar collapses independently, restores keyboard controls and preserves fullscreen", async () => {
  const context = await browser.newContext({ reducedMotion: "reduce" })
  try {
    const page = await context.newPage()
    for (const width of [390, 1440]) {
      await page.setViewportSize({ width, height: 900 })
      for (const theme of ["light", "dark"]) {
        await page.goto(fixture)
        await page.evaluate((theme) => (document.documentElement.dataset.theme = theme), theme)
        const toggle = page.locator(".viewer-toolbar-toggle")
        const initialStage = await page.locator(".viewer-stage").boundingBox()
        const openHandle = await toggle.boundingBox()
        const toolbar = await page.locator(".viewer-toolbar").boundingBox()
        assert.equal(openHandle.height, 20)
        assert.ok(openHandle.y >= toolbar.y)
        assert.ok(openHandle.y + openHandle.height <= toolbar.y + toolbar.height)
        const identity = await page.locator(".viewer-identity").boundingBox()
        assert.ok(identity.x + identity.width <= openHandle.x)
        await page.screenshot({
          path: fileURLToPath(new URL(`viewer-open-handle-${width}-${theme}.png`, screenshots)),
          fullPage: true,
        })
        await page.getByRole("button", { name: "Hide top bar", exact: true }).click()
        await page.mouse.move(0, 450)
        await toggle.blur()
        assert.equal(await page.locator(".viewer-toolbar").isVisible(), false)
        assert.equal(await toggle.getAttribute("aria-expanded"), "false")
        assert.equal(await page.evaluate(() => document.fullscreenElement), null)
        const stage = await page.locator(".viewer-stage").boundingBox()
        assert.equal(stage.y, 0)
        assert.equal(stage.height, 900)
        assert.ok(stage.height > initialStage.height)
        const handle = await toggle.boundingBox()
        assert.equal(handle.x + handle.width / 2, width / 2)
        assert.equal(await toggle.evaluate((node) => getComputedStyle(node).opacity), "0.2")
        await page.waitForFunction(
          () => getComputedStyle(document.querySelector(".viewer-toolbar-toggle")).opacity === "0",
        )
        // Proximity reveals the handle without an invisible overlay intercepting remote input.
        await page.mouse.move(width / 2 + 60, 50)
        assert.equal(await toggle.evaluate((node) => getComputedStyle(node).opacity), "1")
        await toggle.hover()
        assert.equal(await toggle.evaluate((node) => getComputedStyle(node).opacity), "1")
        await toggle.focus()
        await toggle.press("ArrowDown")
        await page.mouse.move(0, 450)
        assert.equal(await toggle.evaluate((node) => getComputedStyle(node).opacity), "1")
        await assertAccessible(page)
        await toggle.press("Enter")
        assert.equal(await toggle.getAttribute("aria-expanded"), "true")
        assert.deepEqual(await page.locator(".viewer-stage").boundingBox(), initialStage)
        await toggle.press("Space")
        await page.locator(".viewer-stage").focus()
        await page.screenshot({
          path: fileURLToPath(new URL(`viewer-collapsed-${width}-${theme}.png`, screenshots)),
          fullPage: true,
        })
        await page.keyboard.press("Control+Alt+Home")
        await page.waitForFunction(
          () => document.activeElement?.getAttribute("aria-label") === "Input",
        )
        assert.equal(await page.locator(".viewer-toolbar").isVisible(), true)
        await page.getByRole("button", { name: "Fullscreen", exact: true }).click()
        await page.waitForFunction(() => !!document.fullscreenElement)
        await page.evaluate(() => document.exitFullscreen())
        assert.equal(await toggle.getAttribute("aria-expanded"), "true")
        await assertNoOverflow(page)
      }
    }
  } finally {
    await context.close()
  }
})

test("thumbnail and description connect, while forgetting stays separate", async () => {
  const context = await browser.newContext()
  try {
    await context.addInitScript(() => {
      localStorage.setItem(
        "recentDevices",
        JSON.stringify([{ address: "192.168.1.20:8080", lastConnectedAt: Date.now() }]),
      )
    })
    await context.route("http://192.168.1.20:8080/**", (route) => route.abort())
    const page = await context.newPage()
    await page.goto(url)
    const device = page.getByRole("button", { name: "Connect to 192.168.1.20:8080", exact: true })
    for (const selector of [".device-thumbnail", ".device-description"]) {
      const [request] = await Promise.all([
        page.waitForRequest((request) => request.url().startsWith("http://192.168.1.20:8080/")),
        device.locator(selector).click(),
      ])
      assert.equal(new URL(request.url()).origin, "http://192.168.1.20:8080")
      await page.getByText("Couldn't connect", { exact: true }).waitFor()
    }
    const lastAddress = await page.evaluate(() => localStorage.getItem("lastAgentAddress"))
    await page.getByRole("button", { name: "Forget 192.168.1.20:8080", exact: true }).click()
    assert.equal(await device.count(), 0)
    assert.equal(await page.evaluate(() => localStorage.getItem("lastAgentAddress")), lastAddress)
    assert.ok(await page.getByRole("heading", { name: "Connect", exact: true }).isVisible())
  } finally {
    await context.close()
  }
})

test("compact viewer variants retain touch targets", async () => {
  const context = await browser.newContext({
    viewport: { width: 390, height: 844 },
    isMobile: true,
    hasTouch: true,
  })
  try {
    const page = await context.newPage()
    await page.goto(fixture)
    for (const name of [
      "Input",
      "Send shortcut",
      "Stream settings",
      "Statistics",
      "Fullscreen",
      "Disconnect",
      "Hide top bar",
    ]) {
      const target = await page.getByRole("button", { name, exact: true }).boundingBox()
      assert.ok(target.width >= 44 && target.height >= 44, name)
    }
    await page.getByRole("button", { name: "Hide top bar", exact: true }).tap()
    await page.waitForFunction(
      () => !document.querySelector(".viewer-toolbar-toggle").hasAttribute("data-visible"),
    )
    assert.equal(
      await page
        .locator(".viewer-toolbar-toggle")
        .evaluate((node) => getComputedStyle(node).opacity),
      "0.2",
    )
    await page.getByRole("button", { name: "Show top bar", exact: true }).tap()
    await page.getByRole("button", { name: "Stream settings", exact: true }).click()
    const select = await page.getByLabel("Frame rate", { exact: true }).boundingBox()
    assert.ok(select.height >= 44)
    await page.getByLabel("Frame rate", { exact: true }).click()
    const option = await page.getByRole("option", { name: "30 fps", exact: true }).boundingBox()
    assert.ok(option.height >= 44)
    await assertNoOverflow(page)
    await assertAccessible(page)
  } finally {
    await context.close()
  }
})

test("menus preserve settings, input, shortcuts, statistics, focus and fullscreen behavior", async () => {
  const context = await browser.newContext({
    viewport: { width: 1440, height: 900 },
    reducedMotion: "reduce",
  })
  try {
    const page = await context.newPage()
    const errors = []
    page.on("pageerror", (error) => errors.push(error.message))
    await page.goto(fixture)
    await page.getByRole("button", { name: "Input", exact: true }).click()
    await page.getByRole("menuitemradio", { name: "Relative", exact: true }).click()
    assert.equal(
      await page.evaluate(() => JSON.parse(localStorage.getItem("inputSettings")).mouse),
      "relative",
    )
    await page.keyboard.press("Escape")
    await page.getByRole("button", { name: "Send shortcut" }).click()
    await page.getByRole("menuitem", { name: "Win", exact: true }).click()
    assert.ok(await page.evaluate(() => window.viewerFixture.inputs.length >= 2))
    const before = await page.locator(".viewer-stage").boundingBox()
    await page.getByRole("button", { name: "Stream settings" }).click()
    assert.deepEqual(await page.locator(".viewer-stage").boundingBox(), before)
    await page.getByLabel("Frame rate", { exact: true }).click()
    await page.getByRole("option", { name: "30 fps", exact: true }).click()
    await page.waitForFunction(() =>
      window.viewerFixture.changes.some((change) => change.framerate === 30),
    )
    await page.getByLabel("Encoder", { exact: true }).click()
    assert.equal(
      await page.getByRole("option", { name: /Hardware H.264/ }).getAttribute("aria-disabled"),
      "true",
    )
    await page.keyboard.press("Escape")
    await assertAccessible(page)
    await page.keyboard.press("Escape")
    await page.getByRole("button", { name: "Statistics", exact: true }).click()
    await page.getByRole("menuitemcheckbox", { name: "Advanced", exact: true }).click()
    await page.keyboard.press("Escape")
    assert.ok(await page.getByRole("region", { name: "Frame pacing" }).isVisible())
    await page.getByRole("button", { name: "Statistics", exact: true }).click()
    await page.getByRole("menuitem", { name: "Help", exact: true }).click()
    await page.getByRole("dialog").waitFor()
    await assertAccessible(page)
    await page.screenshot({
      path: fileURLToPath(new URL("statistics-help.png", screenshots)),
      fullPage: true,
    })
    await page.getByRole("button", { name: "Done", exact: true }).click()
    await page.waitForFunction(
      () => document.activeElement?.getAttribute("aria-label") === "Statistics",
    )
    await page.locator(".viewer-stage").focus()
    await page.keyboard.press("Control+Alt+Home")
    assert.equal(
      await page.evaluate(() => document.activeElement?.getAttribute("aria-label")),
      "Input",
    )
    await page.getByRole("button", { name: "Fullscreen", exact: true }).click()
    await page.waitForFunction(() => !!document.fullscreenElement)
    await page.evaluate(() => document.exitFullscreen())
    await page.getByRole("button", { name: "Disconnect", exact: true }).click()
    assert.ok(await page.getByRole("heading", { name: "Connect", exact: true }).isVisible())
    assert.deepEqual(errors, [])
  } finally {
    await context.close()
  }
})

test("unavailable controls keep explanations and reconnection remains visible", async () => {
  const context = await browser.newContext({ viewport: { width: 390, height: 844 } })
  try {
    const page = await context.newPage()
    await page.goto(`${fixture}?unavailable`)
    const input = page.getByRole("button", { name: "Input unavailable: Input permission denied" })
    await input.waitFor()
    await input.focus()
    await input.hover()
    await page.locator(".k-tooltip").filter({ hasText: "Input permission denied" }).waitFor()
    assert.equal(await input.getAttribute("aria-disabled"), "true")
    await page.goto(`${fixture}?reconnecting`)
    await page.getByText("Connection lost. Reconnecting…", { exact: true }).waitFor()
    await assertNoOverflow(page)
    await assertAccessible(page)
  } finally {
    await context.close()
  }
})

test("popup positioning flips start and end at viewport edges and forwards offsets", async () => {
  const context = await browser.newContext({
    viewport: { width: 390, height: 844 },
    reducedMotion: "reduce",
  })
  try {
    const page = await context.newPage()
    for (const kind of ["menu", "select", "popover"]) {
      const selector = { menu: ".k-menu", select: ".k-select-popup", popover: ".k-popover" }[kind]
      for (const theme of ["light", "dark"]) {
        for (const align of ["start", "end"]) {
          for (const edge of ["start", "end"]) {
            const search = new URLSearchParams({ kind, theme, edge })
            if (align === "end") search.set("align", "end")
            await page.goto(`${url}/tests/fixtures/positioning.html?${search}`)
            await page.locator(".positioning-anchor button").click()
            await page.waitForFunction(
              ({ selector, edge }) =>
                document.querySelector(selector)?.getAttribute("data-align") === edge,
              { selector, edge },
            )
            const anchor = await page.locator(".positioning-anchor button").boundingBox()
            const popup = await page.locator(selector).boundingBox()
            assert.ok(popup.x >= 8 && popup.x + popup.width <= 382)
            const difference =
              edge === "start"
                ? popup.x - anchor.x
                : popup.x + popup.width - (anchor.x + anchor.width)
            assert.ok(Math.abs(difference) < 1, `${kind}: ${align} at ${edge}`)
            const contrast = await page.locator(selector).evaluate((element) => {
              const style = getComputedStyle(element)
              function luminance(color) {
                const channels = color
                  .match(/[\d.]+/g)
                  .slice(0, 3)
                  .map((value) => Number(value) / 255)
                  .map((value) =>
                    value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4,
                  )
                return channels[0] * 0.2126 + channels[1] * 0.7152 + channels[2] * 0.0722
              }
              const border = luminance(style.borderTopColor)
              const surface = luminance(style.backgroundColor)
              return (Math.max(border, surface) + 0.05) / (Math.min(border, surface) + 0.05)
            })
            assert.ok(contrast >= 3, `${kind} edge contrast in ${theme}: ${contrast}`)
          }
        }
      }
      await page.goto(
        `${url}/tests/fixtures/positioning.html?${new URLSearchParams({ kind, side: "top", sideOffset: "12", alignOffset: "7" })}`,
      )
      await page.locator(".positioning-anchor button").click()
      await page.waitForFunction(
        (selector) => document.querySelector(selector)?.getAttribute("data-side") === "top",
        selector,
      )
      const anchor = await page.locator(".positioning-anchor button").boundingBox()
      const popup = await page.locator(selector).boundingBox()
      assert.ok(Math.abs(anchor.y - (popup.y + popup.height) - 12) < 1)
      assert.ok(Math.abs(popup.x - anchor.x - 7) < 1)
      assert.equal(
        await page
          .locator(`${selector} >> ..`)
          .evaluate((element) => getComputedStyle(element).position),
        "fixed",
      )
    }
  } finally {
    await context.close()
  }
})

test("nested resolution and encoder dropdowns remain distinct and inside the viewport", async () => {
  const context = await browser.newContext({ reducedMotion: "reduce" })
  try {
    const page = await context.newPage()
    for (const width of [390, 1440]) {
      await page.setViewportSize({ width, height: 900 })
      for (const theme of ["light", "dark"]) {
        await page.goto(fixture)
        await page.evaluate((theme) => (document.documentElement.dataset.theme = theme), theme)
        await page.getByRole("button", { name: "Stream settings", exact: true }).click()
        for (const label of ["Resolution", "Encoder"]) {
          await page.getByLabel(label, { exact: true }).click()
          const dropdown = page.locator(".k-select-popup[data-open]")
          await dropdown.waitFor()
          const popup = await dropdown.boundingBox()
          assert.ok(popup.x >= 8 && popup.x + popup.width <= width - 8)
          await assertNoOverflow(page)
          await assertAccessible(page)
          await page.screenshot({
            path: fileURLToPath(
              new URL(`dropdown-${label.toLowerCase()}-${width}-${theme}.png`, screenshots),
            ),
            fullPage: true,
          })
          await page.keyboard.press("Escape")
        }
      }
    }
  } finally {
    await context.close()
  }
})

test("component motion preserves selection, popup dismissal and single Connect activation", async () => {
  for (const reducedMotion of ["no-preference", "reduce"]) {
    const context = await browser.newContext({ reducedMotion })
    const page = await context.newPage()
    const errors = []
    page.on("pageerror", (error) => errors.push(error.message))
    try {
      await page.goto(`${url}/tests/fixtures/motion.html`)
      await page.getByRole("tab", { name: "Games", exact: true }).click()
      await page.getByRole("tabpanel").filter({ hasText: "Your games" }).waitFor()
      await page.waitForTimeout(250)
      const selectedTab = await page.getByRole("tab", { name: "Games", exact: true }).boundingBox()
      const indicator = await page.locator(".k-tabs-indicator").boundingBox()
      assert.ok(Math.abs(indicator.x - selectedTab.x) < 1)
      assert.ok(Math.abs(indicator.width - selectedTab.width) < 1)
      await page.getByRole("tab", { name: "Games", exact: true }).press("ArrowLeft")
      assert.equal(
        await page.getByRole("tab", { name: "Apps", exact: true }).getAttribute("aria-selected"),
        "true",
      )
      await page.getByRole("button", { name: "Connection details" }).click()
      await page.getByText("Video and audio stream directly to this browser.").waitFor()
      await page.getByRole("button", { name: "Connection details" }).click()
      await page.locator(".k-disclosure-panel").waitFor({ state: "hidden" })
      await page.getByRole("button", { name: "Open dialog" }).click()
      await page.getByRole("dialog").waitFor()
      await page.keyboard.press("Escape")
      await page.getByRole("dialog").waitFor({ state: "hidden" })
      assert.equal(
        await page
          .getByRole("button", { name: "Open dialog" })
          .evaluate((node) => node === document.activeElement),
        true,
      )
      await page.getByRole("button", { name: "Open menu" }).click()
      await page.getByRole("menuitemcheckbox").click()
      assert.equal(await page.getByRole("menuitemcheckbox").getAttribute("aria-checked"), "true")
      await page.keyboard.press("Escape")
      await page.getByRole("menu").waitFor({ state: "hidden" })
      const connect = page.getByRole("button", { name: "Connect", exact: true })
      await page.locator(".connection-form").evaluate((form) => {
        form.requestSubmit()
        form.requestSubmit()
      })
      await page.getByTestId("connections").filter({ hasText: "Connections: 1" }).waitFor()
      await page.waitForTimeout(220)
      assert.equal(await page.getByTestId("connections").innerText(), "Connections: 1")
      await page.getByLabel("Streamer agent address").fill("[invalid")
      await connect.press("Enter")
      assert.equal(
        await page.getByLabel("Streamer agent address").getAttribute("aria-invalid"),
        "true",
      )
      assert.equal(await connect.getAttribute("data-launching"), null)
      await page.getByLabel("Streamer agent address").fill("192.168.1.20:8080")
      await connect.press("Enter")
      await page.getByTestId("connections").filter({ hasText: "Connections: 2" }).waitFor()
      assert.deepEqual(errors, [])
      await page.setViewportSize({ width: 320, height: 900 })
      await assertNoOverflow(page)
    } finally {
      await context.close()
    }
  }
})

test("theme view transitions preserve rapid toggles and immediate fallbacks", async () => {
  for (const mode of ["normal", "reduced", "unsupported"]) {
    const context = await browser.newContext({
      reducedMotion: mode === "reduced" ? "reduce" : "no-preference",
    })
    const page = await context.newPage()
    const errors = []
    page.on("pageerror", (error) => errors.push(error.message))
    try {
      await page.goto(`${url}/tests/fixtures/motion.html`)
      await page.evaluate((mode) => {
        const nativeTransition = document.startViewTransition.bind(document)
        window.themeTransitionCount = 0
        document.startViewTransition =
          mode === "unsupported"
            ? undefined
            : (...args) => {
                window.themeTransitionCount++
                return nativeTransition(...args)
              }
      }, mode)
      await page.getByRole("button", { name: "Switch to dark mode" }).first().click()
      await page.waitForFunction(() => document.documentElement.dataset.theme === "dark")
      await page.waitForFunction(
        () => !document.documentElement.hasAttribute("data-theme-transition"),
      )
      assert.equal(
        await page.evaluate(() => window.themeTransitionCount),
        mode === "normal" ? 1 : 0,
      )
      await page.evaluate(() => {
        const toggle = document.querySelector('[aria-label="Switch to light mode"]')
        toggle.click()
        toggle.click()
        toggle.click()
      })
      await page.waitForFunction(
        () =>
          document.documentElement.dataset.theme === "light" &&
          !document.documentElement.hasAttribute("data-theme-transition"),
      )
      assert.equal(await page.evaluate(() => localStorage.getItem("kumori-theme")), "light")
      assert.equal(await page.getByRole("button", { name: "Switch to dark mode" }).count(), 2)
      assert.deepEqual(errors, [])
    } finally {
      await context.close()
    }
  }
})
