import assert from "node:assert/strict"
import { after, before, test } from "node:test"
import { spawn } from "node:child_process"
import { existsSync } from "node:fs"
import { mkdir, readFile } from "node:fs/promises"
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

test("shared full viewer exposes desktop input, shortcuts, preferences and close", async () => {
  const page = await browser.newPage()
  try {
    await page.goto(fixture)
    assert.equal(await page.getByRole("toolbar", { name: "Stream controls" }).count(), 0)
    await page.getByRole("button", { name: "Show stream controls" }).click()
    await page.getByRole("button", { name: "Input", exact: true }).click()
    await page.getByRole("menuitemradio", { name: "Absolute", exact: true }).click()
    await page.keyboard.press("Escape")
    await page.getByRole("button", { name: "Send shortcut" }).click()
    await page.getByRole("menuitem", { name: "Alt+Tab", exact: true }).click()
    assert.ok((await page.evaluate(() => window.viewerFixture.inputs)).length >= 4)
    assert.equal(
      await page.evaluate(() => JSON.parse(localStorage.getItem("inputSettings")).mouse),
      "absolute",
    )
    await page.getByRole("button", { name: "Disconnect" }).click()
    await page.locator(".connect-page").waitFor()
    assert.equal(await page.evaluate(() => window.viewerFixture.disconnected), true)
  } finally {
    await page.close()
  }
})

test("streaming dropdown typography follows Statistics HUD", async () => {
  const page = await browser.newPage({ reducedMotion: "reduce" })
  const typography = (locator) =>
    locator.evaluate((element) => {
      const { fontFamily, fontSize, fontWeight, lineHeight, letterSpacing, textTransform, color } =
        getComputedStyle(element)
      return { fontFamily, fontSize, fontWeight, lineHeight, letterSpacing, textTransform, color }
    })
  try {
    await page.goto(fixture)
    await page.getByRole("button", { name: "Show stream controls" }).click()
    await page.getByRole("button", { name: "Statistics", exact: true }).click()
    const heading = await typography(page.getByText("Statistics HUD", { exact: true }))
    const option = await typography(page.getByRole("menuitemradio", { name: "Basic", exact: true }))
    await page.keyboard.press("Escape")
    await page.getByRole("button", { name: "Input", exact: true }).click()
    assert.deepEqual(await typography(page.getByText("Mouse", { exact: true })), heading)
    assert.deepEqual(
      await typography(page.getByRole("menuitemradio", { name: "Absolute", exact: true })),
      option,
    )

    await page.goto(`${fixture}?simple`)
    await page.getByRole("button", { name: "Show stream controls" }).click()
    await page.getByRole("button", { name: "Stream quality", exact: true }).click()
    assert.deepEqual(
      await typography(page.getByRole("heading", { name: "Stream quality", exact: true })),
      heading,
    )
    assert.deepEqual(
      await typography(page.getByRole("button", { name: "Low", exact: true })),
      option,
    )
    await page.keyboard.press("Escape")
    await page.getByRole("button", { name: "Volume", exact: true }).click()
    assert.deepEqual(
      await typography(page.getByRole("heading", { name: "Volume", exact: true })),
      heading,
    )
    assert.deepEqual(await typography(page.locator(".viewer-volume-percent")), option)
  } finally {
    await page.close()
  }
})

test("touch controller defaults to mobile, preserves multitouch edges and releases on cancel", async () => {
  const context = await browser.newContext({
    viewport: { width: 390, height: 844 },
    hasTouch: true,
    isMobile: true,
  })
  const page = await context.newPage()
  try {
    await page.goto(`${fixture}?controller`)
    const overlay = page.getByRole("group", { name: "Touch controller controls" })
    await overlay.waitFor()
    const point = async (name) => {
      const rect = await overlay.getByRole("button", { name, exact: true }).boundingBox()
      return { x: rect.x + rect.width / 2, y: rect.y + rect.height / 2 }
    }
    const south = await point("A")
    const stick = await point("Left stick")
    const session = await context.newCDPSession(page)
    const touch = (id, p) => ({ id, ...p, radiusX: 2, radiusY: 2, force: 1 })
    await page.evaluate(() => {
      window.viewerFixture.inputs.length = 0
    })
    await session.send("Input.dispatchTouchEvent", {
      type: "touchStart",
      touchPoints: [touch(1, south), touch(2, stick)],
    })
    await session.send("Input.dispatchTouchEvent", {
      type: "touchMove",
      touchPoints: [touch(1, south), touch(2, { x: stick.x + 22, y: stick.y - 11 })],
    })
    await page.waitForFunction(() =>
      window.viewerFixture.inputs
        .map(JSON.parse)
        .some(
          (m) =>
            m.type === "gamepad" &&
            m.state.buttons.includes("south") &&
            m.state.left_stick[0] > 0.4,
        ),
    )
    await session.send("Input.dispatchTouchEvent", { type: "touchCancel", touchPoints: [] })
    await page.waitForFunction(() => {
      const states = window.viewerFixture.inputs.map(JSON.parse).filter((m) => m.type === "gamepad")
      return (
        states.at(-1)?.state.buttons.length === 0 &&
        states.at(-1).state.left_stick.every((v) => v === 0)
      )
    })
    const inputs = await page.evaluate(() => window.viewerFixture.inputs.map(JSON.parse))
    assert.equal(
      inputs.some((m) => ["touch", "move", "moveBy", "button"].includes(m.type)),
      false,
    )
    await page.setViewportSize({ width: 844, height: 390 })
    if (await page.getByRole("button", { name: "Close overlay" }).isVisible())
      await page.getByRole("button", { name: "Close overlay" }).click()
    await page.locator('.touch-controller[data-orientation="landscape"]').waitFor()
    const bounds = await overlay.boundingBox()
    for (const rect of await overlay.getByRole("button").evaluateAll((controls) =>
      controls.map((c) => {
        const r = c.getBoundingClientRect()
        return { x: r.x, y: r.y, right: r.right, bottom: r.bottom }
      }),
    )) {
      assert.ok(rect.x >= bounds.x - 1 && rect.y >= bounds.y - 1)
      assert.ok(
        rect.right <= bounds.x + bounds.width + 1 && rect.bottom <= bounds.y + bounds.height + 1,
      )
    }
    for (const [width, height] of [
      [320, 568],
      [768, 1024],
      [1024, 768],
    ]) {
      await page.setViewportSize({ width, height })
      await assertNoOverflow(page)
      const reveal = page.getByRole("button", { name: "Show stream controls" })
      if (await reveal.isVisible()) await reveal.click()
      assert.equal(
        await page.getByRole("button", { name: "Touch controller", exact: true }).isVisible(),
        true,
      )
    }
  } finally {
    await context.close()
  }
})

test("desktop override, layout editing, save retry, and reload preserve user choices", async () => {
  const context = await browser.newContext({ viewport: { width: 1280, height: 800 } })
  const page = await context.newPage()
  try {
    await page.goto(`${fixture}?controller`)
    const overlay = page.getByRole("group", { name: "Touch controller controls" })
    assert.equal(await overlay.count(), 0)
    const menu = page.getByRole("button", { name: "Touch controller", exact: true })
    if (await page.getByRole("button", { name: "Show stream controls" }).isVisible())
      await page.getByRole("button", { name: "Show stream controls" }).click()
    await menu.click()
    await page.getByRole("menuitemradio", { name: "Show", exact: true }).click()
    await page.keyboard.press("Escape")
    await overlay.waitFor()
    if (await page.getByRole("button", { name: "Show stream controls" }).isVisible())
      await page.getByRole("button", { name: "Show stream controls" }).click()
    await menu.click()
    await page.getByRole("menuitem", { name: "Customize layout" }).click()
    const editor = page.getByRole("region", { name: "Customize controller layout" })
    await editor.waitFor()
    const preview = page.getByRole("group", { name: "Controller layout preview" })
    const leftStick = preview.getByRole("button", { name: "Left stick", exact: true })
    await page.getByLabel("Snap to grid").check()
    await page.getByLabel("Grid spacing (px)").fill("20")
    await page.getByLabel("Trigger travel (px)").fill("80")
    const beforeDrag = await leftStick.boundingBox()
    await page.evaluate(() => {
      window.viewerFixture.inputs.length = 0
    })
    await leftStick.dragTo(preview.getByRole("button", { name: "Right stick", exact: true }))
    const snapped = await leftStick.boundingBox()
    const gridBounds = await preview.boundingBox()
    assert.notEqual(snapped.x, beforeDrag.x)
    for (const coordinate of [
      snapped.x + snapped.width / 2 - gridBounds.x,
      snapped.y + snapped.height / 2 - gridBounds.y,
    ])
      assert.ok(Math.abs(coordinate / 20 - Math.round(coordinate / 20)) < 0.01)
    assert.equal(await preview.getAttribute("data-grid"), "true")
    assert.equal(
      await page.evaluate(() =>
        window.viewerFixture.inputs.map(JSON.parse).some((m) => m.type === "gamepad"),
      ),
      false,
    )
    await page.getByLabel("Control", { exact: true }).selectOption("face_group")
    await page.getByLabel("Group buttons", { exact: true }).uncheck()
    await page.getByLabel("Control", { exact: true }).selectOption("south")
    await page.getByLabel("Control size").focus()
    await page.keyboard.press("Home")
    for (let step = 0; step < 28; step++) await page.keyboard.press("ArrowRight")
    await page.getByLabel("Controller opacity").focus()
    await page.keyboard.press("End")
    for (let step = 0; step < 3; step++) await page.keyboard.press("ArrowLeft")
    await page.getByLabel("Visible", { exact: true }).uncheck()
    await page.evaluate(() => {
      window.originalStorageWrite = Storage.prototype.setItem
      Storage.prototype.setItem = function () {
        throw new Error("Storage full")
      }
    })
    await page.getByRole("button", { name: "Done", exact: true }).click()
    await page.getByRole("alert").filter({ hasText: "Could not save your layout" }).waitFor()
    assert.equal(await page.getByLabel("Control size").inputValue(), "72")
    await page.evaluate(() => {
      Storage.prototype.setItem = window.originalStorageWrite
    })
    await page.getByRole("button", { name: "Done", exact: true }).click()
    await editor.waitFor({ state: "detached" })
    await page.reload()
    await overlay.waitFor()
    assert.equal(await overlay.getByRole("button", { name: "A", exact: true }).count(), 0)
    const layout = await page.evaluate(() =>
      JSON.parse(localStorage.getItem("kumori.controller.layout.v1")),
    )
    assert.equal(layout.version, 2)
    assert.deepEqual(layout.grid, { enabled: true, size: 20 })
    assert.equal(layout.triggerTravelPx, 80)
    assert.equal(layout.landscape.south.size, 72)
    assert.equal(layout.landscape.south.hidden, true)
    assert.equal(layout.portrait.south.hidden, false)
    if (await page.getByRole("button", { name: "Show stream controls" }).isVisible())
      await page.getByRole("button", { name: "Show stream controls" }).click()
    await menu.click()
    await page.getByRole("menuitemradio", { name: "Hide", exact: true }).click()
    await page.keyboard.press("Escape")
    await overlay.waitFor({ state: "detached" })
    assert.equal(
      await page.evaluate(() => localStorage.getItem("kumori.controller.visibility.v1")),
      "hide",
    )
    await assertAccessible(page)
  } finally {
    await context.close()
  }
})

test("controller profiles follow the workload, switch labels without changing layout, and resume fresh input", async () => {
  const context = await browser.newContext({
    viewport: { width: 390, height: 844 },
    hasTouch: true,
    isMobile: true,
  })
  const page = await context.newPage()
  try {
    await page.goto(`${fixture}?controller&profiles&playstation`)
    const overlay = page.getByRole("group", { name: "Touch controller controls" })
    await overlay.getByRole("button", { name: "Cross", exact: true }).waitFor()
    assert.equal(await overlay.getByRole("button", { name: "Options", exact: true }).count(), 1)
    const video = await page.locator("video").evaluate((element) => element.srcObject.id)
    const menu = page.getByRole("button", { name: "Touch controller", exact: true })
    if (await page.getByRole("button", { name: "Show stream controls" }).isVisible())
      await page.getByRole("button", { name: "Show stream controls" }).click()
    await menu.click()
    await page.getByRole("menuitem", { name: "Customize layout" }).click()
    await page.getByLabel("Controller opacity").focus()
    await page.keyboard.press("ArrowLeft")
    await page.getByRole("button", { name: "Done", exact: true }).click()
    await overlay.waitFor()
    const saved = await page.evaluate(() => localStorage.getItem("kumori.controller.layout.v1"))
    assert.ok(saved)
    const rect = await overlay.getByRole("button", { name: "Cross", exact: true }).boundingBox()
    const session = await context.newCDPSession(page)
    await session.send("Input.dispatchTouchEvent", {
      type: "touchStart",
      touchPoints: [{ id: 1, x: rect.x + rect.width / 2, y: rect.y + rect.height / 2 }],
    })
    if (await page.getByRole("button", { name: "Show stream controls" }).isVisible())
      await page.getByRole("button", { name: "Show stream controls" }).click()
    await menu.click()
    await page.getByRole("menuitemradio", { name: "Xbox", exact: true }).click()
    await page.keyboard.press("Escape")
    await overlay.getByRole("button", { name: "A", exact: true }).waitFor()
    await session.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] })
    assert.equal(
      await page.evaluate(
        () =>
          window.viewerFixture.inputs
            .map(JSON.parse)
            .filter((m) => m.type === "gamepad")
            .at(-1).state.buttons.length,
      ),
      0,
    )
    await overlay.getByRole("button", { name: "A", exact: true }).tap()
    await page.waitForFunction(() =>
      window.viewerFixture.inputs
        .map(JSON.parse)
        .some((m) => m.type === "gamepad" && m.state.buttons.includes("south")),
    )
    if (await page.getByRole("button", { name: "Show stream controls" }).isVisible())
      await page.getByRole("button", { name: "Show stream controls" }).click()
    await menu.click()
    await page.getByRole("menuitemradio", { name: "PlayStation", exact: true }).click()
    await page.keyboard.press("Escape")
    await overlay.getByRole("button", { name: "Cross", exact: true }).waitFor()
    assert.equal(await page.locator("video").evaluate((element) => element.srcObject.id), video)
    await page.screenshot({
      path: fileURLToPath(new URL("controller-playstation-landscape.png", screenshots)),
    })
    await page.setViewportSize({ width: 390, height: 844 })
    await page.locator('.touch-controller[data-orientation="portrait"]').waitFor()
    await page.screenshot({
      path: fileURLToPath(new URL("controller-playstation-portrait.png", screenshots)),
    })
    await assertNoOverflow(page)
    assert.equal(
      await page.evaluate(() => localStorage.getItem("kumori.controller.layout.v1")),
      saved,
    )
  } finally {
    await context.close()
  }
})

test("a failed controller switch reports the error and retains the actual Xbox labels", async () => {
  const context = await browser.newContext({
    viewport: { width: 390, height: 844 },
    hasTouch: true,
    isMobile: true,
  })
  const page = await context.newPage()
  try {
    await page.goto(`${fixture}?controller&profiles&profile-error`)
    await page.getByRole("group", { name: "Touch controller controls" }).waitFor()
    await page.getByRole("button", { name: "Show stream controls" }).click()
    await page.getByRole("button", { name: "Touch controller", exact: true }).click()
    await page.getByRole("menuitemradio", { name: "PlayStation", exact: true }).click()
    await page.getByRole("alert").filter({ hasText: "Could not switch controller" }).waitFor()
    assert.equal(
      await page
        .getByRole("menuitemradio", { name: "Xbox", exact: true })
        .getAttribute("aria-checked"),
      "true",
    )
    await page.keyboard.press("Escape")
    await page
      .getByRole("group", { name: "Touch controller controls" })
      .getByRole("button", { name: "A", exact: true })
      .waitFor()
    assert.equal(await page.getByRole("button", { name: "Cross", exact: true }).count(), 0)
  } finally {
    await context.close()
  }
})

test("production controller CSS preserves blur at reduced control opacity", async () => {
  const context = await browser.newContext({
    viewport: { width: 390, height: 844 },
    hasTouch: true,
    isMobile: true,
  })
  const page = await context.newPage()
  try {
    await page.goto(`${fixture}?controller`)
    await page.getByRole("group", { name: "Touch controller controls" }).waitFor()
    const output = new URL("../../dist/", import.meta.url)
    const html = await readFile(new URL("index.html", output), "utf8")
    const asset = /href="([^"]+\.css)"/.exec(html)?.[1]
    assert.ok(asset, "Production stylesheet must be built before browser tests")
    const css = await readFile(new URL(asset.replace(/^\//, ""), output), "utf8")
    // Replace development CSS so this checks the production optimizer's actual output.
    await page.evaluate(() =>
      document
        .querySelectorAll('style, link[rel="stylesheet"]')
        .forEach((element) => element.remove()),
    )
    await page.addStyleTag({ content: css })
    const readEffects = () =>
      page.locator(".controller-control, .controller-stick-cap").evaluateAll((elements) =>
        elements.map((element) => {
          const style = getComputedStyle(element)
          return {
            blur: style.backdropFilter,
            opacity: style.opacity,
            background: style.backgroundColor,
          }
        }),
      )
    const before = await readEffects()
    assert.ok(before.length > 0)
    assert.ok(before.every((style) => style.blur === "blur(18px)" && style.opacity === "1"))
    await page
      .locator(".touch-controller")
      .evaluate((element) => element.style.setProperty("--controller-opacity", "0.35"))
    const after = await readEffects()
    assert.ok(after.every((style) => style.blur === "blur(18px)" && style.opacity === "1"))
    assert.notEqual(after[0].background, before[0].background)
    const reusable = await page.evaluate(() => {
      const surface = document.createElement("div")
      surface.className = "viewer-glass"
      surface.style.setProperty("--viewer-glass-tint", "96 32 16")
      surface.style.setProperty("--viewer-glass-alpha", "0.4")
      surface.style.setProperty("--viewer-glass-blur", "9px")
      const nested = document.createElement("div")
      nested.className = "viewer-glass"
      surface.append(nested)
      document.body.append(surface)
      const result = {
        blur: getComputedStyle(surface).backdropFilter,
        tint: getComputedStyle(surface).backgroundColor,
        nestedBlur: getComputedStyle(nested).backdropFilter,
        nestedTint: getComputedStyle(nested).backgroundColor,
      }
      surface.remove()
      return result
    })
    assert.deepEqual(reusable, {
      blur: "blur(9px)",
      tint: "rgba(96, 32, 16, 0.4)",
      nestedBlur: "blur(18px)",
      nestedTint: "rgba(18, 20, 22, 0.54)",
    })
  } finally {
    await context.close()
  }
})

test("landscape overlay respects simple/full controls and isolates touch input", async () => {
  for (const simple of [false, true]) {
    const context = await browser.newContext({
      viewport: { width: 844, height: 390 },
      reducedMotion: simple ? "reduce" : "no-preference",
      isMobile: true,
      hasTouch: true,
    })
    const page = await context.newPage()
    try {
      await page.goto(`${fixture}${simple ? "?simple" : ""}`)
      const overlay = page.getByRole("dialog", { name: "Stream controls" })
      assert.equal(await overlay.count(), 0)
      await page.getByRole("button", { name: "Show stream controls" }).click()
      await overlay.waitFor()
      assert.equal(Math.round((await overlay.boundingBox()).height), 390)
      assert.equal(
        await overlay.evaluate((element) => getComputedStyle(element).animationName),
        simple ? "none" : "viewer-overlay-enter",
      )
      const nav = overlay.getByRole("navigation")
      assert.equal(
        await nav.getByRole("button", { name: "Input", exact: true }).count(),
        simple ? 0 : 1,
      )
      assert.equal(
        await nav.getByRole("button", { name: "Shortcuts", exact: true }).count(),
        simple ? 0 : 1,
      )
      await nav.getByRole("button", { name: "Video", exact: true }).click()
      assert.equal(
        await overlay
          .locator(".viewer-mobile-content")
          .evaluate((element) => getComputedStyle(element).animationName),
        simple ? "none" : "viewer-tab-enter",
      )
      if (simple) await overlay.getByRole("slider").waitFor()
      else await overlay.getByText("Resolution", { exact: true }).waitFor()
      const indicator = nav.locator(".viewer-page-indicator")
      const originalIndicator = await indicator.elementHandle()
      await nav.getByRole("button", { name: "Audio", exact: true }).click()
      assert.equal(
        await indicator.evaluate((element, original) => element === original, originalIndicator),
        true,
      )
      await page.waitForFunction(() => {
        const nav = document.querySelector('nav[aria-label="Settings pages"]')
        const active = nav.querySelector('[aria-current="page"]')
        const indicator = nav.querySelector(".viewer-page-indicator")
        const matrix = new DOMMatrixReadOnly(getComputedStyle(indicator).transform)
        return (
          Math.abs(matrix.m42 - active.offsetTop) < 0.5 &&
          Math.abs(matrix.m41 - active.offsetLeft) < 0.5
        )
      })
      assert.equal(
        await indicator.evaluate(
          (element) => getComputedStyle(element).transitionDuration === "0s",
        ),
        simple,
      )

      await overlay.getByRole("slider", { name: "Volume level" }).fill("40")
      assert.equal(
        await page.evaluate(() => JSON.parse(localStorage.getItem("kumori.viewerAudio")).volume),
        0.4,
      )
      await nav.getByRole("button", { name: "Statistics", exact: true }).click()
      await overlay.getByRole("button", { name: "basic", exact: true }).click()
      await page.locator(".viewer-mobile-stats").waitFor()
      assert.ok((await overlay.boundingBox()).height < 390)
      await overlay.getByRole("button", { name: "Off", exact: true }).click()
      assert.equal(Math.round((await overlay.boundingBox()).height), 390)
      await overlay.getByRole("button", { name: "Close overlay" }).click()
      await page.getByRole("button", { name: "Show stream controls" }).click()
      await overlay.waitFor()
      await page.screenshot({
        path: fileURLToPath(new URL(`overlay-${simple ? "simple" : "full"}.png`, screenshots)),
      })
    } finally {
      await context.close()
    }
  }
})

for (const profile of ["xbox", "playstation"]) {
  test(`${profile} groups slide across eight directions and overlapping face buttons without lifting`, async () => {
    const context = await browser.newContext({
      viewport: { width: 844, height: 390 },
      hasTouch: true,
      isMobile: true,
    })
    const page = await context.newPage()
    try {
      await page.goto(
        `${fixture}?controller&profiles${profile === "playstation" ? "&playstation" : ""}`,
      )
      const overlay = page.getByRole("group", { name: "Touch controller controls" })
      await overlay.waitFor()
      const session = await context.newCDPSession(page)
      const touch = (id, rect, x, y) => ({
        id,
        x: rect.x + rect.width * x,
        y: rect.y + rect.height * y,
        radiusX: 2,
        radiusY: 2,
        force: 1,
      })
      const expectButtons = async (expected) => {
        await page.waitForFunction((buttons) => {
          const state = window.viewerFixture.inputs
            .map(JSON.parse)
            .filter((m) => m.type === "gamepad")
            .at(-1)?.state
          return (
            state &&
            JSON.stringify([...state.buttons].sort()) === JSON.stringify([...buttons].sort())
          )
        }, expected)
      }
      const dpad = await overlay.getByRole("group", { name: "D-pad", exact: true }).boundingBox()
      await session.send("Input.dispatchTouchEvent", {
        type: "touchStart",
        touchPoints: [touch(1, dpad, 0.5, 0.1)],
      })
      for (const [x, y, buttons] of [
        [0.5, 0.1, ["dpad_up"]],
        [0.9, 0.1, ["dpad_up", "dpad_right"]],
        [0.9, 0.5, ["dpad_right"]],
        [0.9, 0.9, ["dpad_right", "dpad_down"]],
        [0.5, 0.9, ["dpad_down"]],
        [0.1, 0.9, ["dpad_down", "dpad_left"]],
        [0.1, 0.5, ["dpad_left"]],
        [0.1, 0.1, ["dpad_left", "dpad_up"]],
        [0.5, 0.5, []],
      ]) {
        await session.send("Input.dispatchTouchEvent", {
          type: "touchMove",
          touchPoints: [touch(1, dpad, x, y)],
        })
        await expectButtons(buttons)
      }
      await session.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] })
      const face = await overlay
        .getByRole("group", { name: "Face buttons", exact: true })
        .boundingBox()
      await session.send("Input.dispatchTouchEvent", {
        type: "touchStart",
        touchPoints: [touch(2, face, 0.5, 0.16)],
      })
      await expectButtons(["north"])
      for (const [x, y, buttons] of [
        [0.75, 0.25, ["north", "east"]],
        [0.84, 0.5, ["east"]],
        [0.5, 0.5, []],
        [1.1, 0.5, []],
        [0.5, 0.84, ["south"]],
      ]) {
        await session.send("Input.dispatchTouchEvent", {
          type: "touchMove",
          touchPoints: [touch(2, face, x, y)],
        })
        await expectButtons(buttons)
      }
      await session.send("Input.dispatchTouchEvent", {
        type: "touchStart",
        touchPoints: [touch(2, face, 0.5, 0.84), touch(3, face, 0.5, 0.16)],
      })
      await expectButtons(["south", "north"])
      await session.send("Input.dispatchTouchEvent", {
        type: "touchEnd",
        touchPoints: [touch(2, face, 0.5, 0.84)],
      })
      await expectButtons(["north"])
      await session.send("Input.dispatchTouchEvent", { type: "touchCancel", touchPoints: [] })
      await expectButtons([])
    } finally {
      await context.close()
    }
  })
}

test("analog triggers start at touch origin, ignore X movement, and honor saved downward travel", async () => {
  const context = await browser.newContext({
    viewport: { width: 844, height: 390 },
    hasTouch: true,
    isMobile: true,
  })
  const page = await context.newPage()
  try {
    await page.goto(`${fixture}?controller`)
    await page.getByRole("group", { name: "Touch controller controls" }).waitFor()
    // Save through the same layout boundary used by the standalone host.
    await page.evaluate(async () => {
      const { defaultControllerLayout } = await import("/tests/fixtures/controller-defaults.ts")
      const layout = defaultControllerLayout()
      layout.triggerTravelPx = 80
      localStorage.setItem("kumori.controller.layout.v1", JSON.stringify(layout))
    })
    await page.reload()
    const overlay = page.getByRole("group", { name: "Touch controller controls" })
    await overlay.waitFor()
    const session = await context.newCDPSession(page)
    const expectTrigger = async (id, expected) =>
      page.waitForFunction(
        ({ id, expected }) => {
          const state = window.viewerFixture.inputs
            .map(JSON.parse)
            .filter((m) => m.type === "gamepad")
            .at(-1)?.state
          return state && Math.abs(state[id] - expected) < 0.01
        },
        { id, expected },
      )
    for (const [id, label] of [
      ["left_trigger", "Left trigger"],
      ["right_trigger", "Right trigger"],
    ]) {
      const rect = await overlay.getByRole("button", { name: label, exact: true }).boundingBox()
      const start = {
        id: 1,
        x: rect.x + rect.width * 0.25,
        y: rect.y + rect.height * 0.75,
        radiusX: 2,
        radiusY: 2,
        force: 1,
      }
      await session.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [start] })
      await expectTrigger(id, 0)
      for (const [dx, dy, value] of [
        [90, 0, 0],
        [90, -20, 0],
        [90, 40, 0.5],
        [-60, 80, 1],
        [0, 130, 1],
        [0, 0, 0],
      ]) {
        await session.send("Input.dispatchTouchEvent", {
          type: "touchMove",
          touchPoints: [{ ...start, x: start.x + dx, y: start.y + dy }],
        })
        await expectTrigger(id, value)
      }
      await session.send("Input.dispatchTouchEvent", { type: "touchCancel", touchPoints: [] })
      await expectTrigger(id, 0)
    }
  } finally {
    await context.close()
  }
})

test("button groups resize and drag together with optional grid snapping", async () => {
  const context = await browser.newContext({ viewport: { width: 1280, height: 800 } })
  const page = await context.newPage()
  try {
    await page.goto(`${fixture}?controller`)
    await page.getByRole("button", { name: "Show stream controls" }).click()
    const menu = page.getByRole("button", { name: "Touch controller", exact: true })
    await menu.click()
    await page.getByRole("menuitemradio", { name: "Show", exact: true }).click()
    await page.keyboard.press("Escape")
    await menu.click()
    await page.getByRole("menuitem", { name: "Customize layout" }).click()
    await page.getByLabel("Control", { exact: true }).selectOption("dpad_group")
    await page.getByLabel("Control size").fill("192")
    await page.getByLabel("Snap to grid").check()
    await page.getByLabel("Grid spacing (px)").fill("24")
    await page.getByRole("button", { name: "Collapse editor" }).click()
    const preview = page.getByRole("group", { name: "Controller layout preview" })
    const group = preview.getByRole("group", { name: "D-pad", exact: true })
    const bounds = await preview.boundingBox()
    const move = async (dx, dy) => {
      const rect = await group.boundingBox()
      await page.mouse.move(rect.x + rect.width / 2, rect.y + rect.height / 2)
      await page.mouse.down()
      await page.mouse.move(rect.x + rect.width / 2 + dx, rect.y + rect.height / 2 + dy)
      await page.mouse.up()
      return group.boundingBox()
    }
    const snapped = await move(37, 53)
    assert.equal(snapped.width, 192)
    for (const value of [snapped.x + 96 - bounds.x, snapped.y + 96 - bounds.y])
      assert.ok(Math.abs(value / 24 - Math.round(value / 24)) < 0.01)
    const child = await group
      .getByRole("button", { name: "D-pad right", exact: true })
      .boundingBox()
    assert.ok(Math.abs(child.x + child.width / 2 - snapped.x - snapped.width * 0.84) < 0.1)
    await page.getByRole("button", { name: "Expand editor" }).click()
    await page.getByLabel("Snap to grid").uncheck()
    await page.getByRole("button", { name: "Collapse editor" }).click()
    const free = await move(7, 11)
    assert.ok(Math.abs(free.x - snapped.x - 7) < 0.1)
    assert.ok(Math.abs(free.y - snapped.y - 11) < 0.1)
    assert.equal(await preview.getAttribute("data-grid"), null)
    await page.getByRole("button", { name: "Done", exact: true }).click()
    await page.reload()
    const savedGroup = page
      .getByRole("group", { name: "Touch controller controls" })
      .getByRole("group", { name: "D-pad", exact: true })
    await savedGroup.waitFor()
    const saved = await savedGroup.boundingBox()
    assert.ok(Math.abs(saved.x - free.x) < 0.1 && Math.abs(saved.y - free.y) < 0.1)
    assert.equal(saved.width, 192)
  } finally {
    await context.close()
  }
})

test("gyro switch is PlayStation-only, sends motion and clears stale samples", async () => {
  const context = await browser.newContext({
    viewport: { width: 390, height: 844 },
    hasTouch: true,
    isMobile: true,
  })
  const page = await context.newPage()
  try {
    await page.goto(`${fixture}?controller&profiles`)
    await page.getByRole("button", { name: "Show stream controls" }).click()
    const menu = page.getByRole("button", { name: "Touch controller", exact: true })
    await menu.click()
    assert.equal(await page.getByRole("switch", { name: "Gyro" }).isDisabled(), true)
    await page.getByRole("menuitemradio", { name: "PlayStation", exact: true }).click()
    await page.getByRole("button", { name: "Controller information" }).click()
    await page.getByText("Some games need a restart after switching.", { exact: true }).waitFor()
    await page.keyboard.press("Escape")
    await page.evaluate(() => {
      DeviceMotionEvent.requestPermission = async () => "denied"
    })
    await page.getByRole("switch", { name: "Gyro" }).click()
    await page.getByRole("alert").filter({ hasText: "Motion permission was denied." }).waitFor()
    await page.evaluate(() => {
      DeviceMotionEvent.requestPermission = async () => "granted"
    })
    await page.getByRole("switch", { name: "Gyro" }).click()
    await page.keyboard.press("Escape")
    await page.getByRole("group", { name: "Touch controller controls" }).waitFor()
    await page.evaluate(
      () => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))),
    )
    await page.evaluate(() =>
      window.dispatchEvent(
        new DeviceMotionEvent("devicemotion", {
          rotationRate: { alpha: 120, beta: -230, gamma: 47 },
        }),
      ),
    )
    await page.waitForFunction(
      () =>
        window.viewerFixture.inputs
          .map(JSON.parse)
          .some(
            (m) =>
              m.type === "gamepad" &&
              m.state.gyroscope?.[0] === 120 &&
              m.state.gyroscope?.[1] === -230,
          ),
      null,
      { timeout: 5000 },
    )
    await page.waitForFunction(() => {
      const state = window.viewerFixture.inputs
        .map(JSON.parse)
        .filter((m) => m.type === "gamepad")
        .at(-1)?.state
      return state?.gyroscope?.every((v) => v === 0)
    })
  } finally {
    await context.close()
  }
})

test("controller settings keep compact switches, aligned headings and icon-only tooltip triggers", async () => {
  for (const landscape of [false, true]) {
    const context = await browser.newContext({
      viewport: landscape ? { width: 844, height: 390 } : { width: 390, height: 844 },
      hasTouch: true,
      isMobile: true,
    })
    const page = await context.newPage()
    try {
      await page.goto(`${fixture}?controller&profiles&playstation`)
      const outline = await page
        .locator('[data-controller-group="dpad_group"]')
        .evaluate((element) => {
          const style = getComputedStyle(element, "::before")
          return {
            border: style.borderTopWidth,
            radius: style.borderRadius,
            pointer: style.pointerEvents,
          }
        })
      assert.deepEqual(outline, { border: "1px", radius: "50%", pointer: "none" })
      await page.getByRole("button", { name: "Show stream controls" }).click()
      if (landscape) await page.getByRole("button", { name: "Controller", exact: true }).click()
      else await page.getByRole("button", { name: "Touch controller", exact: true }).click()
      if (landscape)
        assert.equal(
          await page
            .getByRole("button", { name: "PlayStation", exact: true })
            .evaluate((e) => getComputedStyle(e).color),
          "rgb(163, 206, 218)",
        )
      const toggle = page.getByRole("switch", { name: "Gyro" })
      const rect = await toggle.boundingBox()
      assert.equal(rect.width, 38)
      assert.equal(rect.height, 24)
      const info = page.getByRole("button", { name: "Controller information" })
      assert.equal(await info.evaluate((e) => getComputedStyle(e).borderTopWidth), "0px")
      if (!landscape) {
        const headings = await page
          .locator(".controller-menu .k-menu-label")
          .evaluateAll((elements) => elements.map((e) => e.getBoundingClientRect().left))
        assert.equal(headings[0], headings[1])
      }
      await info.hover()
      await page
        .locator(".k-tooltip")
        .filter({ hasText: "Some games need a restart after switching." })
        .waitFor()
      await page.mouse.move(0, 0)
      await page
        .locator(".k-tooltip[data-open]")
        .filter({ hasText: "Some games need a restart after switching." })
        .waitFor({ state: "detached" })
      await info.tap()
      await page
        .locator(".k-tooltip")
        .filter({ hasText: "Some games need a restart after switching." })
        .waitFor()
      assert.equal(
        await page
          .locator(".k-tooltip")
          .filter({ hasText: "Some games need a restart after switching." })
          .textContent(),
        "Some games need a restart after switching.",
      )
    } finally {
      await context.close()
    }
  }
})

test("controller controls can be saved against the viewer top edge", async () => {
  const context = await browser.newContext({
    viewport: { width: 390, height: 844 },
    hasTouch: true,
    isMobile: true,
  })
  const page = await context.newPage()
  try {
    await page.goto(`${fixture}?controller`)
    await page.getByRole("button", { name: "Show stream controls" }).click()
    await page.getByRole("button", { name: "Touch controller", exact: true }).click()
    await page.getByRole("menuitem", { name: "Customize layout" }).click()
    await page.getByLabel("Control", { exact: true }).selectOption("left_trigger")
    await page.getByLabel("Vertical position").fill("1")
    await page.getByRole("button", { name: "Done", exact: true }).click()
    await page.reload()
    const overlay = page.getByRole("group", { name: "Touch controller controls" })
    await overlay.waitFor()
    const trigger = await overlay
      .getByRole("button", { name: "Left trigger", exact: true })
      .boundingBox()
    const viewer = await page.locator(".embedded-viewer").boundingBox()
    assert.ok(Math.abs(trigger.y - viewer.y) < 1)
  } finally {
    await context.close()
  }
})

test("digital triggers, right-anchored horizontal slider, undo reset, and haptics work", async () => {
  const context = await browser.newContext({
    viewport: { width: 844, height: 390 },
    hasTouch: true,
    isMobile: true,
  })
  const page = await context.newPage()
  try {
    await page.addInitScript(() => {
      window.vibrations = []
      navigator.vibrate = (pattern) => {
        window.vibrations.push(pattern)
        return true
      }
    })
    await page.goto(`${fixture}?controller`)
    const overlay = page.getByRole("group", { name: "Touch controller controls" })
    await overlay.waitFor()
    await page.getByRole("button", { name: "Show stream controls" }).click()
    await page.getByRole("button", { name: "Controller", exact: true }).click()
    await page.getByRole("switch", { name: "Haptics" }).click()
    await page.getByRole("button", { name: "Customize layout" }).click()
    await page.getByLabel("Analog triggers").uncheck()
    assert.equal(await page.getByLabel("Trigger travel (px)").isDisabled(), true)
    await page.getByLabel("Control", { exact: true }).selectOption("right_axis")
    const preview = page.getByRole("group", { name: "Controller layout preview" })
    const rightStick = preview.getByRole("button", { name: "Right stick", exact: true })
    const beforeSlider = await rightStick.boundingBox()
    await page.getByLabel("Horizontal position").fill("0.9")
    const afterSlider = await rightStick.boundingBox()
    assert.ok(afterSlider.x > beforeSlider.x)
    await page.getByRole("button", { name: "Reset this layout" }).click()
    const afterReset = await rightStick.boundingBox()
    assert.ok(Math.abs(afterReset.x - beforeSlider.x) < 1)
    await page.getByRole("button", { name: "Undo reset" }).click()
    const afterUndo = await rightStick.boundingBox()
    assert.ok(Math.abs(afterUndo.x - afterSlider.x) < 1)
    await page.getByRole("button", { name: "Done", exact: true }).click()
    await page.getByRole("button", { name: "Close overlay" }).click()
    await overlay.waitFor()
    const lt = await overlay
      .getByRole("button", { name: "Left trigger", exact: true })
      .boundingBox()
    const session = await context.newCDPSession(page)
    await session.send("Input.dispatchTouchEvent", {
      type: "touchStart",
      touchPoints: [{ id: 1, x: lt.x + lt.width / 2, y: lt.y + lt.height / 2 }],
    })
    await page.waitForFunction(() => {
      const state = window.viewerFixture.inputs
        .map(JSON.parse)
        .filter((m) => m.type === "gamepad")
        .at(-1)?.state
      return state?.left_trigger === 1
    })
    assert.ok((await page.evaluate(() => window.vibrations.length)) > 0)
    await session.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] })
  } finally {
    await context.close()
  }
})

test("phone pairing bounds hostname QR input and exits viewer layout edit mode when phone connects", async () => {
  const context = await browser.newContext({ viewport: { width: 1280, height: 720 } })
  const page = await context.newPage()
  const errors = []
  page.on("pageerror", (error) => errors.push(error.message))
  try {
    await page.goto(`${fixture}?controller&companion`)
    const showControls = page.getByRole("button", { name: "Show stream controls" })
    if (await showControls.isVisible()) await showControls.click()
    const menu = page.getByRole("button", { name: "Touch controller", exact: true })
    await menu.click()
    await page.getByRole("menuitem", { name: "Pair phone controller" }).click()
    const dialog = page.getByRole("dialog", { name: "Pair phone controller" })
    const layout = await dialog.evaluate((popup) => {
      const bounds = popup.getBoundingClientRect()
      const close = popup.querySelector(".k-dialog-close").getBoundingClientRect()
      const footer = popup.querySelector("footer").getBoundingClientRect()
      const done = popup.querySelector("footer button:last-child").getBoundingClientRect()
      const description = popup.querySelector("header p").getBoundingClientRect()
      return {
        closeOffset: [close.left - bounds.left, close.top - bounds.top],
        footerInset: footer.right - done.right,
        footerGap: footer.top - description.bottom,
      }
    })
    assert.deepEqual(layout.closeOffset, [8, 8])
    assert.equal(layout.footerInset, 0)
    assert.ok(layout.footerGap >= 16)
    await page.getByRole("button", { name: "Create pairing link" }).click()
    const hostInput = page.getByLabel("LAN or VPN hostname of this computer")
    await hostInput.waitFor()
    await hostInput.fill(`${"a".repeat(3000)}.local`)
    assert.equal((await hostInput.inputValue()).length, 253)
    assert.deepEqual(errors, [])
    await hostInput.fill("192.168.1.20")
    await page.getByRole("img", { name: "QR code for the phone controller" }).waitFor()
    await page.getByRole("button", { name: "Done", exact: true }).click()

    if (await showControls.isVisible()) await showControls.click()
    await menu.click()
    await page.getByRole("menuitem", { name: "Customize layout" }).click()
    const editor = page.getByRole("region", { name: "Customize controller layout" })
    await editor.waitFor()

    // Connect phone while viewer is in layout edit mode: editor must close and dock must stay accessible.
    await page.evaluate(() => window.viewerFixture.setPhoneConnected?.(true))
    await editor.waitFor({ state: "detached" })
    if (await showControls.isVisible()) await showControls.click()
    await menu.waitFor({ state: "visible" })
    await menu.click()
    await page.getByRole("menuitem", { name: "Manage phone controller" }).waitFor()
    await page.keyboard.press("Escape")

    // Disconnecting the phone must not restore layout edit mode.
    await page.evaluate(() => window.viewerFixture.setPhoneConnected?.(false))
    assert.equal(await editor.count(), 0)
    assert.deepEqual(errors, [])
  } finally {
    await context.close()
  }
})
