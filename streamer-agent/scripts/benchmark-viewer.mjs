import { chromium } from "../../web-stream-client/node_modules/playwright/index.mjs";
import { writeFile } from "node:fs/promises";
const [url, seconds = "40", output, settings = "{}", updates = "[]"] =
  process.argv.slice(2);
const changes = JSON.parse(updates);
const samples = [];
let connected;
let failure;
let page;
const browser = await chromium.launch({
  executablePath: process.env.CHROME_BIN || "/usr/bin/google-chrome",
  headless: true,
  args: ["--no-sandbox", "--autoplay-policy=no-user-gesture-required"],
});
try {
  page = await browser.newPage();
  await page.goto(url + "/capabilities");
  connected = await page.evaluate(
    async ({ url, settings }) => {
      const peer = new RTCPeerConnection();
      const video = document.createElement("video");
      video.style.width = "960px";
      video.autoplay = true;
      video.muted = true;
      document.body.replaceChildren(video);
      peer.ontrack = (e) => {
        if (e.track.kind === "video") {
          video.srcObject = new MediaStream([e.track]);
          video.play();
        }
      };
      peer.addTransceiver("video", { direction: "recvonly" });
      peer.addTransceiver("audio", { direction: "recvonly" });
      const channel = peer.createDataChannel("input");
      await peer.setLocalDescription(await peer.createOffer());
      await new Promise((resolve) => {
        if (peer.iceGatheringState === "complete") resolve();
        else
          peer.onicegatheringstatechange = () => {
            if (peer.iceGatheringState === "complete") resolve();
          };
      });
      const response = await fetch(url + "/offer", {
        method: "POST",
        headers: { "Content-Type": "application/sdp" },
        body: peer.localDescription.sdp,
      });
      const sdp = await response.text();
      if (!response.ok) throw new Error(sdp);
      const session = url + response.headers.get("location");
      await peer.setRemoteDescription({ type: "answer", sdp });
      const update = await fetch(session, {
        method: "PATCH",
        signal: AbortSignal.timeout(20000),
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(settings),
      });
      if (!update.ok) throw new Error(await update.text());
      window.benchmark = { peer, video, session, channel };
      return update.json();
    },
    { url, settings: JSON.parse(settings) },
  );
  await page.waitForFunction(
    () => window.benchmark.video.readyState >= 2,
    undefined,
    {
      timeout: 30000,
    },
  );
  console.log(JSON.stringify({ connected }));
  const started = performance.now();
  for (let i = 0; i < Number(seconds); i++) {
    await new Promise((r) =>
      setTimeout(r, Math.max(0, started + (i + 1) * 1000 - performance.now())),
    );
    for (const change of changes.filter((change) => change.at === i + 1)) {
      if (change.input) {
        await page.evaluate((messages) => {
          const channel = window.benchmark.channel;
          if (channel.readyState !== "open")
            throw new Error("Input channel is closed");
          for (const message of messages) channel.send(JSON.stringify(message));
        }, change.input);
        console.log(JSON.stringify({ inputSent: change.input, at: change.at }));
      }
      if (!change.settings) continue;
      const response = await page.evaluate(async (settings) => {
        const result = await fetch(window.benchmark.session, {
          method: "PATCH",
          signal: AbortSignal.timeout(20000),
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(settings),
        });
        if (!result.ok) throw new Error(await result.text());
        return result.json();
      }, change.settings);
      console.log(JSON.stringify({ change, response }));
    }
    samples.push(
      await page.evaluate(async () => {
        const b = window.benchmark;
        const stats = await b.peer.getStats();
        const video = [...stats.values()].find(
          (s) => s.type === "inbound-rtp" && s.kind === "video",
        );
        const canvas = document.createElement("canvas");
        canvas.width = 128;
        canvas.height = 72;
        const context = canvas.getContext("2d", { willReadFrequently: true });
        context.drawImage(b.video, 0, 0, 128, 72);
        const pixels = context.getImageData(0, 0, 128, 72).data;
        let sum = 0,
          squares = 0,
          nonBlack = 0;
        for (let index = 0; index < pixels.length; index += 4) {
          const luma =
            (pixels[index] + pixels[index + 1] + pixels[index + 2]) / 3;
          sum += luma;
          squares += luma * luma;
          if (luma > 5) nonBlack++;
        }
        const count = pixels.length / 4,
          mean = sum / count;
        const response = await fetch(b.session + "/stats");
        if (!response.ok)
          throw new Error(`Agent stats failed: ${response.status}`);
        const audio = [...stats.values()].find(
          (s) => s.type === "inbound-rtp" && s.kind === "audio",
        );
        return {
          time: Date.now(),
          image: {
            mean,
            variance: squares / count - mean * mean,
            nonBlackFraction: nonBlack / count,
          },
          audio,
          inputState: b.channel.readyState,
          connection: b.peer.connectionState,
          ...video,
          agent: await response.json(),
        };
      }),
    );
    const current = samples.at(-1);
    const previous = samples.at(-3);
    if (previous && current.framesDecoded <= previous.framesDecoded)
      throw new Error("The receiver stopped decoding video for two seconds");
    if (
      previous &&
      previous.audio?.packetsReceived > 0 &&
      current.audio?.packetsReceived <= previous.audio.packetsReceived
    )
      throw new Error("The receiver stopped receiving audio for two seconds");
  }
  if (samples.at(-1)?.framesDecoded < 1)
    throw new Error("The receiver decoded no video frames");
} catch (error) {
  failure = String(error);
  process.exitCode = 1;
  console.error(error);
} finally {
  if (output) {
    await writeFile(
      output,
      JSON.stringify({ connected, samples, failure }, null, 2),
    );
    if (page)
      await page
        .screenshot({ path: output.replace(/\.json$/, ".png") })
        .catch(() => {});
  }
  if (page)
    await page
      .evaluate(async () => {
        if (window.benchmark)
          await fetch(window.benchmark.session, {
            method: "DELETE",
            signal: AbortSignal.timeout(5000),
          });
      })
      .catch(() => {});
  await browser.close();
}
