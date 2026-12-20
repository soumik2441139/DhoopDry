import { chromium } from "@playwright/test";
import { gzipSync } from "node:zlib";
import { readFile, readdir } from "node:fs/promises";
import { join } from "node:path";
import { preview } from "vite";

const [baseline, candidate, screenshotDir] = process.argv.slice(2);
if (!baseline || !candidate)
  throw Error("Pass the baseline and candidate Vite output directories.");

const median = (values) =>
  [...values].sort((a, b) => a - b)[Math.floor(values.length / 2)];
const profile = {
  viewport: { width: 390, height: 844 },
  isMobile: true,
  hasTouch: true,
  deviceScaleFactor: 2,
};
const browser = await chromium.launch();

async function measure(outDir, name) {
  const server = await preview({
    configFile: false,
    build: { outDir },
    preview: { host: "127.0.0.1", port: 0 },
  });
  const address = server.httpServer.address();
  const url = `http://127.0.0.1:${address.port}/`;
  const runs = [];
  try {
    for (let trial = 0; trial < 5; trial += 1) {
      const context = await browser.newContext(profile);
      try {
        const page = await context.newPage();
        const session = await context.newCDPSession(page);
        await session.send("Network.enable");
        await session.send("Network.setCacheDisabled", { cacheDisabled: true });
        await session.send("Network.emulateNetworkConditions", {
          offline: false,
          latency: 150,
          downloadThroughput: 200000,
          uploadThroughput: 93750,
          connectionType: "cellular3g",
        });
        await session.send("Emulation.setCPUThrottlingRate", { rate: 4 });
        await page.addInitScript(() => {
          window.measurements = { lcp: null, cls: 0 };
          new PerformanceObserver((list) => {
            for (const entry of list.getEntries())
              window.measurements.lcp = entry.startTime;
          }).observe({ type: "largest-contentful-paint", buffered: true });
          let start = -Infinity;
          let previous = -Infinity;
          let cluster = 0;
          new PerformanceObserver((list) => {
            for (const entry of list.getEntries()) {
              if (entry.hadRecentInput) continue;
              if (
                entry.startTime - previous >= 1000 ||
                entry.startTime - start >= 5000
              ) {
                start = entry.startTime;
                cluster = 0;
              }
              previous = entry.startTime;
              cluster += entry.value;
              window.measurements.cls = Math.max(
                window.measurements.cls,
                cluster,
              );
            }
          }).observe({ type: "layout-shift", buffered: true });
        });
        await page.goto(url, { waitUntil: "load" });
        // Use the same passive observation interval for each run.
        await page.waitForTimeout(2200);
        const measurements = await page.evaluate(() => ({
          ...window.measurements,
          requests: performance.getEntriesByType("resource").length + 1,
        }));
        if (measurements.lcp == null)
          throw Error("No LCP sample was recorded.");
        runs.push(measurements);
      } finally {
        await context.close();
      }
    }
    if (screenshotDir) {
      for (const width of [360, 390, 430, 768, 1440]) {
        const page = await browser.newPage({
          viewport: { width, height: width < 768 ? 844 : 1000 },
        });
        await page.goto(url);
        await page.screenshot({
          path: join(screenshotDir, `${name}-${width}.png`),
          fullPage: true,
        });
        await page.close();
      }
    }
    const assets = await readdir(join(outDir, "assets"));
    const bundles = {};
    for (const prefix of ["index", "Map", "Scan"]) {
      const name = assets.find(
        (name) => name.startsWith(`${prefix}-`) && name.endsWith(".js"),
      );
      if (name)
        bundles[prefix] = gzipSync(
          await readFile(join(outDir, "assets", name)),
        ).length;
    }
    return {
      runs,
      medianLcpMs: median(runs.map((run) => run.lcp)),
      medianCls: median(runs.map((run) => run.cls)),
      medianRequests: median(runs.map((run) => run.requests)),
      gzippedBytes: bundles,
    };
  } finally {
    await server.close();
  }
}

try {
  console.log(
    JSON.stringify(
      {
        browser: browser.version(),
        profile,
        baseline: await measure(baseline, "before"),
        candidate: await measure(candidate, "after"),
      },
      null,
      2,
    ),
  );
} finally {
  await browser.close();
}
