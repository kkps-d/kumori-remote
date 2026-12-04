import { spawn } from "node:child_process";
import { existsSync } from "node:fs";
import { setTimeout } from "node:timers/promises";
import { chromium } from "playwright";

export async function openPreview(port = 5188) {
  const url = `http://127.0.0.1:${port}`;
  const server = spawn(
    process.execPath,
    [
      "../node_modules/vite/bin/vite.js",
      "preview",
      "--host",
      "127.0.0.1",
      "--port",
      String(port),
      "--strictPort",
    ],
    {
      cwd: new URL("../", import.meta.url),
      stdio: ["ignore", "pipe", "pipe"],
    },
  );
  let output = "";
  server.stdout.on("data", (chunk) => {
    output += chunk;
  });
  server.stderr.on("data", (chunk) => {
    output += chunk;
  });
  try {
    let ready = false;
    for (let attempt = 0; attempt < 80; attempt++) {
      if (server.exitCode !== null) throw new Error(`Preview failed: ${output}`);
      try {
        const response = await fetch(url);
        if (response.ok) {
          ready = true;
          break;
        }
      } catch {
        /* The server is still starting. */
      }
      await setTimeout(100);
    }
    if (!ready) throw new Error(`Preview did not start: ${output}`);
    const installedBrowser = [
      process.env.KUMORI_BROWSER_PATH,
      "/opt/google/chrome/chrome",
      "/usr/bin/chromium",
    ].find((path) => path && existsSync(path));
    const browser = await chromium.launch({
      executablePath: installedBrowser,
      headless: true,
      args: ["--no-sandbox", "--disable-dev-shm-usage"],
    });
    return {
      url,
      browser,
      async close() {
        await browser.close();
        server.kill();
      },
    };
  } catch (error) {
    server.kill();
    throw error;
  }
}
