import assert from "node:assert/strict";
import { createRequire } from "node:module";

const require = createRequire(new URL("../frontend/package.json", import.meta.url));
const { chromium } = require("playwright");
const web = process.env.SMOKE_WEB_URL || "http://127.0.0.1:5173";
const api = (process.env.SMOKE_API_BASE || "http://localhost:8000").replace(/\/$/, "") + "/api/v1";
const browser = await chromium.launch({ args: ["--enable-unsafe-swiftshader"] });
try {
  for (const city of ["Delhi", "Bhubaneswar"]) {
    const page = await browser.newPage({ viewport: { width: 360, height: 800 } });
    page.setDefaultTimeout(25_000);
    await page.goto(web);
    await page.getByRole("combobox").selectOption(city);
    if (city === "Delhi" && process.env.SMOKE_MAP === "true") {
      const tile = page.waitForResponse((response) => {
        const url = new URL(response.url());
        return /^maps\.geo\.ap-south-1\.(amazonaws\.com|api\.aws)$/.test(url.hostname) &&
          url.pathname.includes("/tiles/") && response.ok();
      }, { timeout: 25_000 });
      await page.getByText("Choose on map").click();
      await tile;
      await page.locator(".maplibregl-canvas").waitFor();
      await page.getByText("Hide map").click();
      console.log("Amazon Location map tile loaded on the hosted origin");
    }
    let reference;
    if (city === "Bhubaneswar") {
      await page.getByText(/SkyScan ·/).click();
      await page.getByText("Calibrate Rooftop").click();
      for (const elevation of [5, 10, 20]) {
        await page.getByLabel("Elevation °").fill(String(elevation));
        await page.getByText("Save direction").click();
      }
      const uncertainty = page.getByLabel(/^Measurement uncertainty/);
      if (await uncertainty.isVisible()) await uncertainty.fill("4");
      const saved = page.waitForResponse((response) => response.url().split("?")[0] === `${api}/skyscan/profile`
        && response.request().method() === "POST");
      await page.getByText("Apply horizon").click();
      const response = await saved;
      assert.equal(response.status(), 200);
      reference = (await response.json()).profile_id;
      await page.getByText(/Horizon applied/).waitFor();
    }
    const pending = page.waitForResponse((response) =>
      [`${api}/compare`, `${api}/analyze`].includes(response.url()) && response.request().method() === "POST");
    await page.getByRole("button", { name: "Find drying window" }).click();
    const response = await pending;
    assert.equal(response.status(), 200, await response.text());
    const result = await response.json();
    assert.equal(result.weather.provenance.classification, "weather_model");
    assert.ok(result.weather.hours.every((hour) => hour.wind_direction_deg === null ||
      (hour.wind_direction_deg >= 0 && hour.wind_direction_deg < 360)));
    await page.getByText("Compare spots").waitFor();
    if (process.env.SMOKE_SCORE_V2 === "true") {
      assert.equal(result.model.model_version, "opportunity-heuristic-2");
      assert.ok(result.spots.every(({ relative_opportunity_score: score }) => score >= 0 && score < 1 && score !== null));
      if (!reference) await page.getByText(/Obstructions are unknown/).waitFor();
      console.log(`${city} API scores: ${JSON.stringify(result.spots.map((spot) => [spot.spot_id, spot.relative_opportunity_score]))}`);
    }
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
    if (reference) {
      const body = response.request().postDataJSON();
      body.spots[0].horizon_profile_id = reference;
      delete body.spots[0].horizon_profile;
      const replay = await page.request.post(response.url(), { data: body });
      assert.equal(replay.status(), 200, await replay.text());
      assert.ok((await replay.json()).provenance.some((item) => item.classification === "sensor_estimated"));
    }
    console.log(`${city}: mobile layout, real weather and analysis passed${reference ? "; SkyScan saved and persisted" : ""}`);
    await page.close();
  }
} finally {
  await browser.close();
}
