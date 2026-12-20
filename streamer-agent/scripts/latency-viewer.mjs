import { chromium } from "../../web-stream-client/node_modules/playwright/index.mjs";
import { writeFile } from "node:fs/promises";
const [url, output, seconds = "35"] = process.argv.slice(2);
const browser = await chromium.launch({
  headless: true,
  args: ["--no-sandbox", "--autoplay-policy=no-user-gesture-required"],
});
let page;
try {
  page = await browser.newPage();
  await page.goto(url + "/capabilities");
  const result = await page.evaluate(
    async ({ url, seconds }) => {
      const peer = new RTCPeerConnection();
      const video = document.createElement("video");
      video.autoplay = true;
      video.muted = true;
      document.body.replaceChildren(video);
      peer.ontrack = ({ track }) => {
        if (track.kind === "video") {
          video.srcObject = new MediaStream([track]);
          void video.play();
        }
      };
      peer.addTransceiver("video", { direction: "recvonly" });
      const channel = peer.createDataChannel("input");
      await peer.setLocalDescription(await peer.createOffer());
      await new Promise((resolve) => {
        if (peer.iceGatheringState === "complete") resolve();
        else
          peer.onicegatheringstatechange = () => {
            if (peer.iceGatheringState === "complete") resolve();
          };
      });
      let response;
      for (let attempt = 0; attempt < 90; attempt++) {
        response = await fetch(url + "/offer", {
          method: "POST",
          headers: { "Content-Type": "application/sdp" },
          body: peer.localDescription.sdp,
        });
        if (response.status !== 503 || response.headers.get("Retry-After") !== "1") break;
        await new Promise((r) => setTimeout(r, 1000));
      }
      const answer = await response.text();
      if (!response.ok) throw new Error(answer);
      const session = new URL(response.headers.get("Location"), url).href;
      window.acceptanceSession = session;
      await peer.setRemoteDescription({ type: "answer", sdp: answer });
      const update = await fetch(session, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          encoder: "va",
          width: 1280,
          height: 720,
          framerate: 60,
          bitrateKbps: 8000,
        }),
      });
      if (!update.ok) throw new Error(await update.text());
      const info = await update.json();
      if (info.settings.encoder !== "va") throw new Error("VA-API required for both builds");
      await new Promise((resolve, reject) => {
        const timeout = setTimeout(() => reject(new Error("input did not open")), 15000);
        if (channel.readyState === "open") {
          clearTimeout(timeout);
          resolve();
        } else
          channel.onopen = () => {
            clearTimeout(timeout);
            resolve();
          };
      });
      const canvas = document.createElement("canvas");
      canvas.width = 16;
      canvas.height = 16;
      const context = canvas.getContext("2d", { willReadFrequently: true });
      let lastFrame,
        level,
        waiting,
        timeoutCount = 0;
      const gaps = [],
        latency = [];
      function frame(now) {
        if (lastFrame !== undefined) gaps.push(now - lastFrame);
        lastFrame = now;
        context.drawImage(video, 30, 30, 32, 32, 0, 0, 16, 16);
        const pixel = context.getImageData(8, 8, 1, 1).data;
        level = (pixel[0] + pixel[1] + pixel[2]) / 3 > 128;
        if (waiting && level === waiting.expected) {
          latency.push(now - waiting.sent);
          waiting.resolve();
          waiting = undefined;
        }
        video.requestVideoFrameCallback(frame);
      }
      video.requestVideoFrameCallback(frame);
      await new Promise((r) => setTimeout(r, 4000));
      gaps.length = 0;
      const before = await peer.getStats();
      const started = performance.now();
      while (performance.now() - started < seconds * 1000) {
        await new Promise((r) => setTimeout(r, 113 + (latency.length % 11) * 7));
        await new Promise((resolve) => {
          const timer = setTimeout(() => {
            timeoutCount++;
            waiting = undefined;
            resolve();
          }, 2500);
          waiting = {
            expected: !level,
            sent: performance.now(),
            resolve: () => {
              clearTimeout(timer);
              resolve();
            },
          };
          channel.send(JSON.stringify({ type: "key", code: "Space", down: true }));
          channel.send(JSON.stringify({ type: "key", code: "Space", down: false }));
        });
      }
      const after = await peer.getStats();
      const inbound = (stats) =>
        [...stats.values()].find((r) => r.type === "inbound-rtp" && r.kind === "video") ?? {};
      const first = inbound(before),
        last = inbound(after),
        counters = {};
      for (const name of [
        "packetsReceived",
        "packetsLost",
        "framesDecoded",
        "freezeCount",
        "totalFreezesDuration",
        "nackCount",
        "pliCount",
        "retransmittedPacketsReceived",
        "jitterBufferDelay",
        "jitterBufferEmittedCount",
        "totalDecodeTime",
      ])
        counters[name] = (last[name] ?? 0) - (first[name] ?? 0);
      const percentile = (values, q) =>
        [...values].sort((a, b) => a - b)[
          Math.min(values.length - 1, Math.floor(values.length * q))
        ] ?? null;
      const result = {
        settings: info.settings,
        genericNack: /a=rtcp-fb:\d+ nack\r?$/m.test(answer),
        rtx: /a=rtpmap:\d+ rtx\/90000/i.test(answer),
        inputSamples: latency.length,
        inputTimeouts: timeoutCount,
        inputToDecodedFrameMs: {
          p50: percentile(latency, 0.5),
          p95: percentile(latency, 0.95),
          p99: percentile(latency, 0.99),
          max: Math.max(...latency),
        },
        frameGapMs: {
          p95: percentile(gaps, 0.95),
          p99: percentile(gaps, 0.99),
          max: Math.max(...gaps),
          over100: gaps.filter((v) => v > 100).length,
        },
        counters,
        latency,
        gaps,
      };
      await fetch(session, { method: "DELETE" });
      peer.close();
      return result;
    },
    { url, seconds: Number(seconds) },
  );
  await writeFile(output, JSON.stringify(result, null, 2));
  console.log(JSON.stringify({ output, ...result, latency: undefined, gaps: undefined }));
} finally {
  if (page)
    await page
      .evaluate(async () => {
        if (window.acceptanceSession)
          await fetch(window.acceptanceSession, { method: "DELETE" }).catch(() => {});
      })
      .catch(() => {});
  await browser.close();
}
