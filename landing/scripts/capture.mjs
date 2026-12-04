import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { execFileSync } from "node:child_process";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { openPreview } from "./browser.mjs";

const gaming = process.argv.includes("--gaming");
const motion = process.argv.includes("--motion");
if (motion && !process.env.KUMORI_FFMPEG_PATH)
  throw new Error("Set KUMORI_FFMPEG_PATH to an FFmpeg executable to export the animated preview.");
const output = new URL(gaming ? "../exports/gaming/" : "../exports/", import.meta.url);
await mkdir(output, { recursive: true });
const preview = await openPreview(5189);
try {
  for (const [device, width, height] of [
    ["desktop", 1440, 1000],
    ["mobile", 390, 844],
  ]) {
    for (const theme of ["light", "dark"]) {
      const context = await preview.browser.newContext({
        viewport: { width, height },
        deviceScaleFactor: 2,
        reducedMotion: "reduce",
      });
      try {
        await context.addInitScript((value) => localStorage.setItem("kumori-theme", value), theme);
        const page = await context.newPage();
        await page.goto(gaming ? `${preview.url}/gaming/` : preview.url);
        await page.evaluate(() => document.fonts.ready);
        await page.locator("img").evaluateAll(async (images) => {
          await Promise.all(images.map((image) => image.decode()));
        });
        await page.locator("video[poster]").evaluateAll(async (videos) => {
          await Promise.all(
            videos.map(
              (video) =>
                new Promise((resolve, reject) => {
                  const poster = new Image();
                  poster.onload = resolve;
                  poster.onerror = reject;
                  poster.src = video.poster;
                }),
            ),
          );
        });
        await page
          .getByRole("button", {
            name: theme === "light" ? "Switch to dark mode" : "Switch to light mode",
            exact: true,
          })
          .waitFor();
        await page.screenshot({
          path: new URL(`${device}-${theme}.png`, output).pathname,
          fullPage: true,
        });
        const heroName = device === "desktop" ? `hero-${theme}` : `hero-mobile-${theme}`;
        await page.screenshot({ path: new URL(`${heroName}.png`, output).pathname });
      } finally {
        await context.close();
      }
    }
  }
  if (gaming && motion) {
    const temporary = await mkdtemp(join(tmpdir(), "kumori-motion-"));
    const context = await preview.browser.newContext({
      viewport: { width: 1440, height: 1000 },
      reducedMotion: "no-preference",
      recordVideo: { dir: temporary, size: { width: 1440, height: 1000 } },
    });
    try {
      const page = await context.newPage();
      await page.goto(`${preview.url}/gaming/`);
      await page.evaluate(() => document.fonts.ready);
      await page.waitForFunction(() =>
        [...document.querySelectorAll(".stream-tile video")].every(
          (video) => video.readyState >= 2 && !video.paused && video.currentTime > 0.2,
        ),
      );
      await page.waitForTimeout(6500);
      const video = page.video();
      await context.close();
      const source = await video.path();
      const common = ["-y", "-loglevel", "error", "-ss", "1.5", "-i", source, "-t", "4"];
      execFileSync(process.env.KUMORI_FFMPEG_PATH, [
        ...common,
        "-vf",
        "scale=1100:-2",
        "-an",
        "-c:v",
        "libx264",
        "-preset",
        "fast",
        "-crf",
        "22",
        "-pix_fmt",
        "yuv420p",
        "-movflags",
        "+faststart",
        new URL("hero-motion.mp4", output).pathname,
      ]);
      execFileSync(process.env.KUMORI_FFMPEG_PATH, [
        ...common,
        "-vf",
        "fps=12,scale=960:-1:flags=lanczos,split[a][b];[a]palettegen=stats_mode=diff[p];[b][p]paletteuse=dither=bayer:bayer_scale=3",
        new URL("hero-motion.gif", output).pathname,
      ]);
    } finally {
      await context.close();
      await rm(temporary, { recursive: true, force: true });
    }
  }
  await writeFile(
    new URL("README.md", output),
    `# ${gaming ? "Gaming landing" : "Landing"} screenshots\n\nProduction build, local fonts, 2× pixel density. Desktop: 1440 CSS px; mobile: 390 CSS px. Hero images show the first viewport: 1000 CSS px on desktop and 844 CSS px on mobile. All previews are illustrative. Regenerate from the repository root with \`npm run screenshots${gaming ? " -- --gaming" : ""}\`.\n`,
  );
  console.log(`Screenshots saved to ${output.pathname}`);
} finally {
  await preview.close();
}
