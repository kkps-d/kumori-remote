import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { execFileSync, spawn } from "node:child_process";
import { mkdtemp, mkdir, writeFile, readFile, rm, symlink, unlink } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { setTimeout as delay } from "node:timers/promises";
import { chromium } from "playwright";
import AxeBuilder from "@axe-core/playwright";

const moduleDirectory = fileURLToPath(new URL("../..", import.meta.url));
let directory, service, browser, baseURL, page;
const password = "browser-test-admin-password";
const definition = {
  software_id: "synthetic-game",
  software_version: "first",
  software_name: "Synthetic Game",
  description: "An installed game shared across the local network.",
  software_platform: "Windows",
  execution_environment: "Linux with Wine",
  container_image:
    "registry.example.test/kumori/synthetic@sha256:aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa",
  cover_image: "",
  instructions: "Build the runtime in your terminal. Supply game files separately.",
  mounts: [
    { purpose: "software", container_path: "/opt/game" },
    { purpose: "player", container_path: "/home/player/profile" },
  ],
  launch_profile: {
    width_px: 1280,
    height_px: 720,
    frames_per_second: 60,
    quality_preset: "",
    arguments: [],
    environment: {},
  },
  resource_estimates: { cpu_cores: 4, memory_gib: 8, graphics_memory_gib: 4, installation_gib: 1 },
};

before(async () => {
  directory = await mkdtemp(path.join(tmpdir(), "kumori-repository-browser-"));
  await writeFile(path.join(directory, "password"), password);
  await writeFile(path.join(directory, "token"), "browser-test-catalog-token");
  execFileSync("go", ["build", "-o", path.join(directory, "repository"), "./server"], {
    cwd: moduleDirectory,
    env: { ...process.env, GOCACHE: process.env.GOCACHE ?? "/tmp/kumori-go-cache" },
  });
  // Pick an OS-assigned port without reserving a long-lived fixed development port.
  const { createServer } = await import("node:net");
  const listener = createServer();
  await new Promise((resolve) => listener.listen(0, "127.0.0.1", resolve));
  const port = listener.address().port;
  await new Promise((resolve) => listener.close(resolve));
  baseURL = `http://127.0.0.1:${port}`;
  service = spawn(path.join(directory, "repository"), [], {
    cwd: moduleDirectory,
    env: {
      ...process.env,
      REPOSITORY_LISTEN_ADDRESS: `127.0.0.1:${port}`,
      REPOSITORY_STORAGE_ROOT: path.join(directory, "data"),
      REPOSITORY_UI_PATH: path.join(moduleDirectory, "ui/dist"),
      REPOSITORY_ADMIN_PASSWORD_FILE: path.join(directory, "password"),
      REPOSITORY_CATALOG_TOKEN_FILE: path.join(directory, "token"),
      REPOSITORY_NFS_HOST: "192.0.2.10",
      REPOSITORY_LAN_SUBNET: "192.0.2.0/24",
    },
    stdio: ["ignore", "pipe", "pipe"],
  });
  let logs = "";
  service.stderr.on("data", (chunk) => {
    logs += chunk;
  });
  let ready = false;
  for (let attempt = 0; attempt < 100; attempt++) {
    if (
      await fetch(`${baseURL}/healthz`)
        .then((response) => response.ok)
        .catch(() => false)
    ) {
      ready = true;
      break;
    }
    await delay(50);
  }
  assert.ok(ready, logs);
  await mkdir(path.join(directory, "data/staging/prepared-game/bin"), { recursive: true });
  await writeFile(
    path.join(directory, "data/staging/prepared-game/bin/game.exe"),
    "synthetic executable",
  );
  browser = await chromium.launch({
    executablePath: process.env.KUMORI_BROWSER_PATH,
    headless: true,
    args: ["--no-sandbox"],
  });
  const context = await browser.newContext({
    viewport: { width: 1440, height: 1000 },
    reducedMotion: "reduce",
  });
  page = await context.newPage();
  page.setDefaultTimeout(10000);
});

after(async () => {
  await browser?.close();
  if (service && service.exitCode === null) {
    service.kill("SIGTERM");
    await new Promise((resolve) => service.once("exit", resolve));
  }
  if (directory) await rm(directory, { recursive: true, force: true });
});

test("admin signs in, imports a definition, publishes files and explicitly creates a version", async () => {
  const errors = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await page.goto(baseURL);
  await page.getByLabel("Admin password").fill("incorrect-password");
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await page.getByRole("alert").filter({ hasText: "Incorrect admin password" }).waitFor();
  await page.getByLabel("Admin password").fill(password);
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await page.getByRole("heading", { name: "Software", exact: true }).waitFor();
  await page.getByRole("button", { name: "Add software", exact: true }).last().click();
  await page.getByRole("button", { name: "Import YAML", exact: true }).click();
  await page.getByLabel("YAML definition", { exact: true }).fill(JSON.stringify(definition));
  await page.getByRole("button", { name: "Load into form" }).click();
  await page.getByLabel("Software name", { exact: true }).waitFor();
  await page.getByRole("button", { name: "Save definition", exact: true }).click();
  await page.getByRole("heading", { name: "Synthetic Game", exact: true }).waitFor();
  await page.getByLabel("Server staging directory").selectOption("prepared-game");
  await page.getByRole("button", { name: "Publish installation", exact: true }).click();
  await page.getByText("Published", { exact: true }).waitFor();
  await page.getByRole("button", { name: "Make active", exact: true }).click();
  await page.getByText("This is the active version.", { exact: true }).waitFor();
  const exported = await page.request.get(
    `${baseURL}/api/v1/software/synthetic-game/versions/first/yaml`,
  );
  assert.equal(exported.status(), 200);
  const yaml = await exported.text();
  assert.match(yaml, /software_version: first/);
  assert.doesNotMatch(yaml, /required_files|file_checksums/);
  assert.equal(await page.getByRole("button", { name: "Verify files", exact: true }).count(), 0);
  await page.getByRole("button", { name: "Edit definition", exact: true }).click();
  await page.getByLabel("Description", { exact: true }).fill("Edited without a new version.");
  await page.getByRole("button", { name: "Save definition", exact: true }).click();
  await page.getByRole("button", { name: "Edit definition", exact: true }).waitFor();
  await page.getByText("Edited without a new version.", { exact: true }).waitFor();
  assert.equal(await page.getByLabel("Version", { exact: true }).locator("option").count(), 1);
  await page.getByRole("button", { name: "Create version", exact: true }).click();
  await page.getByLabel("New version name", { exact: true }).fill("premium-test");
  await page.getByRole("button", { name: "Create version", exact: true }).last().click();
  await page.getByText("Unpublished", { exact: true }).waitFor();
  assert.equal(await page.getByLabel("Version", { exact: true }).locator("option").count(), 2);
  await page.getByLabel("Version", { exact: true }).selectOption("first");
  assert.deepEqual(errors, []);
});

test("artwork uploads and URLs survive YAML round trips without creating versions", async () => {
  const fixture = path.join(moduleDirectory, "server/testdata/artwork.webp");
  await page.getByRole("button", { name: "Edit definition", exact: true }).click();
  await page.getByLabel("Upload cover image", { exact: true }).setInputFiles(fixture);
  await page.waitForFunction(
    () => document.querySelector('img[alt="Cover image preview"]')?.naturalWidth > 0,
  );
  const cover = await page.getByLabel("Cover image URL", { exact: true }).inputValue();
  assert.match(cover, /^\/api\/v1\/artwork\/.+\.webp$/);
  await page.getByLabel("Upload alternate image", { exact: true }).setInputFiles({
    name: "invalid.webp",
    mimeType: "image/webp",
    buffer: Buffer.from("not an image"),
  });
  await page.locator(".editor-error").filter({ hasText: "Upload a PNG" }).waitFor();
  assert.equal(await page.getByLabel("Alternate image URL", { exact: true }).inputValue(), "");
  await page.getByLabel("Upload alternate image", { exact: true }).setInputFiles(fixture);
  await page.waitForFunction(
    () => document.querySelector('img[alt="Alternate image preview"]')?.naturalWidth > 0,
  );
  const alternate = await page.getByLabel("Alternate image URL", { exact: true }).inputValue();
  assert.match(alternate, /^\/api\/v1\/artwork\/.+\.webp$/);
  assert.notEqual(cover, alternate);
  await page.getByRole("button", { name: "Save definition", exact: true }).click();
  await page.getByRole("img", { name: "Synthetic Game alternate artwork", exact: true }).waitFor();
  const exported = await page.request.get(
    `${baseURL}/api/v1/software/synthetic-game/versions/first/yaml`,
  );
  const yaml = await exported.text();
  assert.ok(yaml.includes(`alternate_image: ${alternate}`));
  await page.getByRole("button", { name: "Edit definition", exact: true }).click();
  await page.getByRole("button", { name: "Import YAML", exact: true }).click();
  await page.getByLabel("YAML definition", { exact: true }).fill(yaml);
  await page.getByRole("button", { name: "Load into form" }).click();
  assert.equal(
    await page.getByLabel("Alternate image URL", { exact: true }).inputValue(),
    alternate,
  );
  assert.equal(await page.getByLabel("Cover image URL", { exact: true }).inputValue(), cover);
  await page.getByLabel("Alternate image URL", { exact: true }).fill(cover);
  await page.getByRole("button", { name: "Save definition", exact: true }).click();
  await page.getByRole("button", { name: "Edit definition", exact: true }).waitFor();
  assert.equal(
    await page
      .getByRole("img", { name: "Synthetic Game alternate artwork", exact: true })
      .getAttribute("src"),
    cover,
  );
  assert.equal(await page.getByLabel("Version", { exact: true }).locator("option").count(), 2);
});

test("publication failures retain staging and recover after an unsafe link is removed", async () => {
  await mkdir(path.join(directory, "data/staging/replacement-game/bin"), { recursive: true });
  await writeFile(
    path.join(directory, "data/staging/replacement-game/bin/game.exe"),
    "replacement game",
  );
  await page.getByLabel("Version", { exact: true }).selectOption("premium-test");
  const escape = path.join(directory, "data/staging/replacement-game/outside-link");
  await symlink(path.join(directory, "password"), escape);
  // Refresh server-side staging discovery after preparing a directory externally.
  await page.reload();
  await page.getByRole("button", { name: "Synthetic Game Version first" }).click();
  await page.getByLabel("Version", { exact: true }).selectOption("premium-test");
  await page.getByLabel("Server staging directory").selectOption("replacement-game");
  await page.getByRole("button", { name: "Publish installation", exact: true }).click();
  await page.getByText(/link must resolve within this installation/).waitFor();
  assert.equal(
    await readFile(path.join(directory, "data/staging/replacement-game/bin/game.exe"), "utf8"),
    "replacement game",
  );
  await unlink(escape);
  await page.getByRole("button", { name: "Publish installation", exact: true }).click();
  await page.getByText("Published", { exact: true }).waitFor();
});

test("failed definition saves preserve the draft and focus visible local feedback", async () => {
  await page.setViewportSize({ width: 390, height: 900 });
  await page.getByRole("button", { name: "Edit definition", exact: true }).click();
  await page.getByLabel("Writable player mount", { exact: true }).fill("/opt/game");
  await page.getByRole("button", { name: "Save definition", exact: true }).click();
  await page.locator(".editor-error").waitFor();
  assert.equal(
    await page.locator(".editor-error").evaluate((element) => document.activeElement === element),
    true,
  );
  assert.equal(
    await page.getByLabel("Writable player mount", { exact: true }).inputValue(),
    "/opt/game",
  );
  const bounds = await page.locator(".editor-error").boundingBox();
  assert.ok(bounds.y >= 0 && bounds.y < 900, "Error is within the visible viewport");
  await mkdir(path.join(moduleDirectory, "playwright-output"), { recursive: true });
  await page.screenshot({
    path: path.join(moduleDirectory, "playwright-output/editor-error-390.png"),
  });
  await page.getByRole("button", { name: "Back", exact: true }).click();
});

test("library, editor and storage remain accessible on desktop and narrow screens", async () => {
  await page.getByLabel("Version", { exact: true }).selectOption("first");
  await mkdir(path.join(moduleDirectory, "playwright-output"), { recursive: true });
  for (const width of [1440, 390]) {
    await page.setViewportSize({ width, height: 1000 });
    for (const view of ["details", "editor", "storage"]) {
      if (view === "editor")
        await page.getByRole("button", { name: "Edit definition", exact: true }).click();
      if (view === "storage") {
        await page.getByRole("button", { name: "Back", exact: true }).click();
        await page.getByRole("button", { name: "Storage & operations" }).click();
      }
      await page.evaluate(() => document.fonts.ready);
      assert.equal(
        await page.evaluate(() => document.documentElement.scrollWidth > innerWidth),
        false,
        `${width} ${view} overflow`,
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
        `${width} ${view}`,
      );
      await page.screenshot({
        path: path.join(moduleDirectory, `playwright-output/${view}-${width}.png`),
        fullPage: true,
      });
    }
    await page.getByRole("button", { name: "Software library", exact: true }).click();
  }
  await page.getByRole("button", { name: "Sign out", exact: true }).click();
  await page.getByLabel("Admin password", { exact: true }).waitFor();
});
