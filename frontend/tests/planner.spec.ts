import { test, expect, type Page } from "@playwright/test";
import { readFileSync } from "node:fs";
const sample = (name: string) =>
  JSON.parse(readFileSync("../fixtures/" + name + ".json", "utf8")).data;
const action = (p: Page) =>
  p.getByRole("button", { name: "Find drying window" });
test.beforeEach(async ({ page }) => {
  await page.goto("/");
  await expect(action(page)).toBeVisible();
});
test("manual location and comparison", async ({ page }) => {
  if (process.env.SCREEN_DIR)
    await page.screenshot({
      path: process.env.SCREEN_DIR + "/planner.png",
      fullPage: true,
    });
  await page
    .getByLabel("Choose a city", { exact: true })
    .selectOption("Coordinates");
  await page.getByLabel("Latitude").fill("22");
  await page.getByText("Spot names and rain shelter").click();
  await page.getByLabel("Name for Rooftop").fill("Upper roof");
  await page.getByLabel("Rain shelter at Rooftop").check();
  await page.route("**/compare*", (r) => {
    const body = r.request().postDataJSON();
    expect(body.location.latitude).toBe(22);
    expect(body.spots[0]).toMatchObject({ name: "Upper roof", overhead_obstruction: "rain shelter" });
    return r.fulfill({ json: sample("comparison_success") });
  });
  await action(page).click();
  await expect(page.locator("h1")).toHaveText("Upper roof");
  await page.getByRole("button", { name: /Balcony/ }).click();
  await expect(page.getByRole("slider")).toBeVisible();
  await page.getByText("Edit location or spots").click();
  await expect(page.getByLabel("Latitude")).toHaveValue("22");
});
test("geolocation granted", async ({ context, page }) => {
  await context.grantPermissions(["geolocation"]);
  await context.setGeolocation({ latitude: 12, longitude: 77 });
  await page.getByRole("button", { name: "Locate me" }).click();
  await expect(page.getByLabel("Latitude")).toHaveValue("12.000000");
});
function partialHorizon() {
  const original = sample("skyscan_profile").horizon;
  const profile = {
    ...original,
    model_version: "horizon-autoshadow-1",
    geometry_provenance: { ...original.geometry_provenance, source: "Synthetic test", classification: "synthetic_fixture" },
    resolution_deg: 90,
    sky_view_factor: null,
    samples: [{ azimuth_deg: 0, elevation_deg: -2 }],
  };
  const rays = [0, 90, 180, 270].map((azimuth) => ({
    azimuth_deg: azimuth,
    elevation_deg: azimuth ? null : -2,
    building_deg: azimuth ? null : -2,
    terrain_deg: null,
    skyscan_deg: null,
    used_sources: azimuth ? [] : ["buildings"],
    uncertainty_deg: null,
    missing: azimuth ? ["Building heights unknown"] : [],
    building_height_evidence: [],
  }));
  return { profile, rays };
}

test("AutoShadow uses the matching spot and preserves unknown bearings", async ({ page }) => {
  const evidence = partialHorizon();
  await page.route("**/horizon/evidence", (route) => {
    expect(route.request().postDataJSON()).toMatchObject({ geometry_source: "building", observer_height_m: 12 });
    return route.fulfill({ json: evidence });
  });
  await page.route("**/compare*", (route) => {
    const [roof, balcony] = route.request().postDataJSON().spots;
    expect(roof.horizon_profile).toEqual(evidence.profile);
    expect(balcony.horizon_profile).toBeUndefined();
    return route.fulfill({ json: sample("comparison_success") });
  });
  await page.getByText(/AutoShadow · Check/).click();
  await page.getByRole("button", { name: "Check automatic shade for Rooftop" }).click();
  await expect(page.getByText(/1 of 4 directions supported/)).toBeVisible();
  await page.getByText("Inspect a direction").click();
  await page.getByRole("combobox", { name: /Compass bearing/ }).selectOption("90");
  await expect(page.getByText("Obstruction angle unknown")).toBeVisible();
  await action(page).click();
  await page.getByText("Sun position and local horizon").click();
  await expect(page.getByText(/1 of 4 directions supported/)).toBeVisible();
  await expect(page.getByText(/Solar trajectory is unavailable/)).toBeVisible();
  if (process.env.SCREEN_DIR) {
    await page.screenshot({ path: process.env.SCREEN_DIR + "/results-fixture.png", fullPage: true });
  }
});

test("AutoShadow errors leave planning usable and height changes clear evidence", async ({ page }) => {
  let calls = 0;
  await page.route("**/horizon/evidence", (route) => {
    calls += 1;
    return calls === 1
      ? route.fulfill({ status: 503, json: { message: "Building catalog unavailable" } })
      : route.fulfill({ json: partialHorizon() });
  });
  await page.route("**/compare*", (route) => {
    expect(route.request().postDataJSON().spots[0].horizon_profile).toBeUndefined();
    return route.fulfill({ json: sample("comparison_success") });
  });
  await page.getByText(/AutoShadow · Check/).click();
  const check = page.getByRole("button", { name: "Check automatic shade for Rooftop" });
  await check.click();
  await expect(page.getByRole("alert")).toContainText("Building catalog unavailable");
  await expect(action(page)).toBeEnabled();
  await check.click();
  await expect(page.getByText(/1 of 4 directions supported/)).toBeVisible();
  await expect(page.getByText("Partial directional evidence")).toHaveAttribute("data-coverage", "partial");
  await page.getByText(/Spot heights above ground/).click();
  await page.getByRole("spinbutton", { name: "Rooftop" }).fill("14");
  await expect(page.getByText(/1 of 4 directions supported/)).toHaveCount(0);
  await action(page).click();
  await expect(page.getByText("Compare spots")).toBeVisible();
});

test("unchecked and unsupported shade use the same neutral status", async ({ page }) => {
  const evidence = partialHorizon();
  evidence.profile.samples = [];
  await page.route("**/horizon/evidence", (route) => route.fulfill({ json: {
    profile: evidence.profile,
    rays: evidence.rays.map((ray) => ({ ...ray, elevation_deg: null, building_deg: null, used_sources: [] })),
  } }));
  await page.getByText(/AutoShadow · Check/).click();
  const rooftop = page.getByRole("region", { name: "Rooftop shade evidence" });
  const neutral = await rooftop.getByText("Surroundings have not been checked.").evaluate((node) => getComputedStyle(node).color);
  await rooftop.getByRole("button", { name: "Check automatic shade for Rooftop" }).click();
  const unavailable = rooftop.getByText("No supported directions");
  await expect(unavailable).toHaveAttribute("data-coverage", "none");
  await expect(unavailable).toHaveCSS("color", neutral);
  await expect(action(page)).toBeEnabled();
});

test("a late AutoShadow response cannot apply after a city change", async ({ page }) => {
  let release = () => {};
  const pending = new Promise<void>((resolve) => { release = resolve; });
  await page.route("**/horizon/evidence", async (route) => {
    await pending;
    await route.fulfill({ json: partialHorizon() }).catch(() => {});
  });
  await page.route("**/compare*", (route) => {
    expect(route.request().postDataJSON().spots[0].horizon_profile).toBeUndefined();
    return route.fulfill({ json: sample("comparison_success") });
  });
  await page.getByText(/AutoShadow · Check/).click();
  const request = page.waitForRequest("**/horizon/evidence");
  await page.getByRole("button", { name: "Check automatic shade for Rooftop" }).click();
  await request;
  await page.getByLabel("Choose a city", { exact: true }).selectOption("Delhi");
  release();
  await expect(page.getByText(/Checking surroundings for Rooftop/)).toHaveCount(0);
  await action(page).click();
  await expect(page.getByText("Compare spots")).toBeVisible();
});
test("scrubbing the hourly suitability leaves the best-window score stable", async ({
  page,
}) => {
  const forecast = sample("comparison_success");
  for (const hour of forecast.weather.hours) hour.wind_speed_mps = 4.200000000000002;
  await page.route("**/compare*", (route) =>
    route.fulfill({ json: forecast }),
  );
  await action(page).click();
  const hourly = page.getByText(/Hourly drying suitability/);
  await expect(hourly).toContainText("0.75");
  await page.getByRole("slider").press("End");
  await expect(hourly).toContainText("0.85");
  await expect(page.getByText("4.2 m/s", { exact: true })).toBeVisible();
  await expect(
    page.getByRole("button", { name: /Rooftop · best window/ }),
  ).toContainText("0.80");
  await expect(page.locator("h1")).toHaveText("Rooftop");
});
test("mobile city selection works with geolocation denied", async ({
  page,
  context,
}) => {
  await page.setViewportSize({ width: 360, height: 800 });
  await page.getByRole("link", { name: "Continue", exact: true }).click();
  const cdp = await context.newCDPSession(page);
  await cdp.send("Browser.setPermission", {
    origin: new URL(page.url()).origin,
    permission: { name: "geolocation" },
    setting: "denied",
  });
  await page.getByRole("button", { name: "Locate me" }).click();
  await expect(page.getByRole("alert")).toContainText("Choose a city");
  await page
    .getByRole("combobox", { name: "Choose a city" })
    .selectOption("Delhi");
  await expect(page.getByText(/Using the city centre/)).toBeVisible();
  await page.route("**/compare*", (route) => {
    expect(route.request().postDataJSON().location).toEqual({
      latitude: 28.6139,
      longitude: 77.209,
    });
    return route.fulfill({ json: sample("comparison_success") });
  });
  await page.getByRole("link", { name: "Continue to spots" }).click();
  await action(page).click();
  await expect(page.getByRole("heading", { name: "Rooftop" })).toBeVisible();
  expect(
    await page.evaluate(() => document.documentElement.scrollWidth),
  ).toBeLessThanOrEqual(360);
});
test("ties show a shared window without selecting a winner", async ({
  page,
}) => {
  const json = sample("comparison_success");
  json.comparison.status = "no_clear_winner";
  json.comparison.winner_spot_id = null;
  json.comparison.shade_unknown = true;
  json.spots[0].relative_opportunity_score = 0.6801;
  json.spots[1].relative_opportunity_score = 0.68;
  await page.route("**/compare*", (route) => route.fulfill({ json }));
  await action(page).click();
  await expect(page.locator("h1")).toHaveText(
    "No clear winner · shade unknown",
  );
  await expect(page.getByText("Shared drying window")).toBeVisible();
  await expect(page.getByText("Best drying window")).toHaveCount(0);
});
test("ties with different best windows display no overall time or rain chance", async ({
  page,
}) => {
  const json = sample("comparison_success");
  Object.assign(json.comparison, {
    status: "no_clear_winner",
    winner_spot_id: null,
    window: null,
  });
  await page.route("**/compare*", (route) => route.fulfill({ json }));
  await action(page).click();
  await expect(page.locator("h1")).toHaveText("No clear winner");
  await expect(page.getByText("Shared drying window")).toHaveCount(0);
  await expect(page.getByText("Peak hourly rain chance")).toHaveCount(0);
});
for (const { title, peak, coverage, rain } of [
  { title: "dry", peak: 0, coverage: "complete", rain: false },
  { title: "rainy", peak: 65, coverage: "complete", rain: true },
  { title: "partial", peak: 25, coverage: "partial", rain: true },
  { title: "missing", peak: null, coverage: "unavailable", rain: false },
]) {
  test(`${title} rain evidence is visible on the recommendation`, async ({
    page,
  }) => {
    const json = sample("comparison_success");
    json.comparison.window.rain = {
      peak_hourly_rain_chance_pct: peak,
      chance_coverage: coverage,
      rain_possible: rain,
    };
    await page.route("**/compare*", (route) => route.fulfill({ json }));
    await action(page).click();
    if (peak === null)
      await expect(page.getByText("Rain data unavailable")).toBeVisible();
    else
      await expect(page.getByLabel("Rain risk in this window")).toContainText(
        `Peak hourly rain chance ${peak}%`,
      );
    if (coverage === "partial")
      await expect(page.getByText(/Partial rain data/)).toBeVisible();
    await expect(page.getByRole("alert")).toHaveCount(Number(rain));
  });
}
test("deadline is timezone aware and an ineligible forecast gives no later recommendation", async ({
  page,
  context,
}) => {
  const cdp = await context.newCDPSession(page);
  await cdp.send("Emulation.setTimezoneOverride", {
    timezoneId: "Asia/Kolkata",
  });
  const json = sample("comparison_success");
  const cutoff = "2026-01-01T09:00";
  const expected = "2026-01-01T03:30:00.000Z";
  Object.assign(json.comparison, {
    status: "no_suitable_window",
    winner_spot_id: null,
    window: null,
    desired_deadline: expected,
  });
  const deadline = page.getByLabel(/Bring laundry in by/);
  await deadline.fill(cutoff);
  await expect(deadline).toHaveValue(cutoff);
  await page.route("**/compare*", (route) => {
    expect(route.request().postDataJSON().desired_deadline).toBe(expected);
    return route.fulfill({ json });
  });
  await action(page).click();
  await expect(page.locator("h1")).toHaveText(
    "No suitable window before 9 a.m.",
  );
  await expect(page.getByText("Best drying window")).toHaveCount(0);
});
for (const name of ["weather_provider_failure", "missing_building_geometry"]) {
  test(name, async ({ page }) => {
    const json = sample(name);
    await page.route("**/compare*", (r) => r.fulfill({ status: 503, json }));
    await action(page).click();
    await expect(page.getByRole("alert")).toContainText(json.message);
    await expect(action(page)).toBeEnabled();
  });
}
test("manual SkyScan", async ({ page }) => {
  await page.route(/\/skyscan\/profile\?preserve_gaps=true$/, (r) => {
    expect(r.request().postDataJSON().samples).toHaveLength(4);
    expect(r.request().postDataJSON().measurement_uncertainty_deg).toBe(10);
    return r.fulfill({ json: sample("skyscan_profile") });
  });
  await page.getByText(/SkyScan ·/).click();
  await page.getByText("Calibrate Rooftop").click();
  await expect(page.getByText(/Save at least three directions/)).toBeVisible();
  await expect(
    page.getByRole("button", { name: "Apply horizon" }),
  ).toBeDisabled();
  await expect(page.getByText(/The camera helps you aim/)).toBeVisible();
  await page.evaluate(() => {
    Object.defineProperty(window, "DeviceOrientationEvent", {
      value: undefined,
      configurable: true,
    });
    Object.defineProperty(navigator.mediaDevices, "getUserMedia", {
      value: async () => {
        throw new DOMException("Denied", "NotAllowedError");
      },
    });
  });
  await page.getByRole("button", { name: "Camera & compass" }).click();
  await expect(page.getByText(/Preview unavailable/)).toBeVisible();
  await expect(page.getByText(/Compass unavailable/)).toBeVisible();
  await page.getByLabel("Elevation °").fill("91");
  await expect(
    page.getByRole("button", { name: "Save direction" }),
  ).toBeDisabled();
  for (const el of [5, 10, 20, 15]) {
    await page.getByLabel("Elevation °").fill(String(el));
    await page.getByText("Save direction").click();
  }
  await page
    .getByRole("button", { name: "0° → 5° · Edit", exact: true })
    .click();
  await page.getByLabel("Elevation °").fill("12");
  await page.getByText("Save correction").click();
  await expect(
    page.getByRole("button", { name: "0° → 12° · Edit", exact: true }),
  ).toBeVisible();
  await expect(page.getByLabel(/How closely did you estimate/)).toHaveValue(
    "rough",
  );
  await page.getByLabel(/How closely did you estimate/).selectOption("known");
  await expect(
    page.getByText(/Enter your uncertainty in degrees/),
  ).toBeVisible();
  await expect(
    page.getByRole("button", { name: "Apply horizon" }),
  ).toBeDisabled();
  await page.getByLabel(/How closely did you estimate/).selectOption("rough");
  await expect(
    page.getByRole("button", { name: "Apply horizon" }),
  ).toBeEnabled();
  await page.getByText("Apply horizon").click();
  await expect(page.getByText(/Horizon applied/)).toBeVisible();
});
async function useCanvasCamera(page: Page) {
  await page.evaluate(() => {
    Object.defineProperty(navigator.mediaDevices, "getUserMedia", {
      configurable: true,
      value: async () => {
        const canvas = document.createElement("canvas");
        canvas.getContext("2d")?.fillRect(0, 0, 10, 10);
        return canvas.captureStream(5);
      },
    });
    Object.defineProperty(window, "DeviceOrientationEvent", {
      configurable: true,
      value: class extends Event {},
    });
  });
}

test("a lost SkyScan camera returns to manual entry and can restart", async ({ page }) => {
  await page.getByText(/SkyScan ·/).click();
  await page.getByText("Calibrate Rooftop").click();
  await useCanvasCamera(page);
  const start = page.getByRole("button", { name: "Camera & compass" });
  const stop = page.getByRole("button", { name: "Stop preview" });
  await start.click();
  await expect(stop).toBeVisible();
  await page.locator("video").evaluate((video) => {
    const track = ((video as HTMLVideoElement).srcObject as MediaStream).getVideoTracks()[0];
    track.stop();
    track.dispatchEvent(new Event("ended"));
  });
  await expect(page.getByText(/Camera stopped/)).toBeVisible();
  await expect(stop).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Use approximate reading" })).toHaveCount(0);
  await expect(page.locator("video")).toHaveJSProperty("srcObject", null);
  await page.getByLabel("Elevation °").fill("10");
  await page.getByRole("button", { name: "Save direction" }).click();
  await expect(page.getByText(/Recorded directions: 0°/)).toBeVisible();
  await start.click();
  await expect(stop).toBeVisible();
  await expect(page.getByText(/Recorded directions: 0°/)).toBeVisible();
});

test("camera assisted sample requires review and can be discarded", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/#shade");
  await page.getByText(/SkyScan ·/).click();
  await page.getByText("Calibrate Rooftop").click();
  await useCanvasCamera(page);
  await page.getByRole("button", { name: "Camera & compass" }).click();
  const capture = page.getByRole("button", { name: "Use approximate reading" });
  await expect(capture).toBeDisabled();
  await capture.scrollIntoViewIfNeeded();
  await page.evaluate(() => {
    const send = () => window.dispatchEvent(Object.assign(new Event("deviceorientationabsolute"), {
      absolute: true, alpha: 310, beta: 102, gamma: 0,
    }));
    const sensor = window.setInterval(send, 50);
    window.setTimeout(() => window.clearInterval(sensor), 3000);
  });
  await expect(capture).toBeEnabled();
  await capture.click();
  if (process.env.SCREEN_DIR) await page.screenshot({ path: `${process.env.SCREEN_DIR}/390-skyscan-camera-synthetic.png` });
  await expect(page.getByLabel("Direction °")).toHaveValue("50");
  await expect(page.getByLabel("Elevation °")).toHaveValue("12");
  await expect(page.getByRole("button", { name: "Save direction" })).toBeDisabled();
  await page.getByLabel(/I checked the suggested bearing/).check();
  await page.getByRole("button", { name: "Save direction" }).click();
  await expect(page.getByText(/Recorded directions: 50°/)).toBeVisible();
  await page.getByRole("button", { name: "Discard 50° measurement" }).click();
  await expect(page.getByText(/Recorded directions: 50°/)).toHaveCount(0);
  await page.getByRole("button", { name: "Undo last measurement change" }).click();
  await expect(page.getByText(/Recorded directions: 50°/)).toBeVisible();
  page.once("dialog", (dialog) => dialog.accept());
  await page.getByRole("button", { name: "Clear scan" }).click();
  await expect(page.getByText(/Recorded directions: 50°/)).toHaveCount(0);
  await page.route(/\/skyscan\/profile\?preserve_gaps=true$/, (route) => {
    const body = route.request().postDataJSON();
    expect(body.orientation_calibration).toContain("Manual true-north");
    expect(body.samples).toHaveLength(3);
    return route.fulfill({ json: sample("skyscan_profile") });
  });
  for (const elevation of [5, 10, 20]) {
    await page.getByLabel("Elevation °").fill(String(elevation));
    await page.getByRole("button", { name: "Save direction" }).click();
  }
  await page.getByLabel(/How closely did you estimate/).selectOption("known");
  await page.getByLabel(/Measurement uncertainty/).fill("4");
  await page.getByText("Apply horizon").click();
  await expect(page.getByText(/Horizon applied/)).toBeVisible();
});
test("mobile journey", async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 800 });
  if (process.env.SCREEN_DIR)
    await page.screenshot({
      path: process.env.SCREEN_DIR + "/mobile.png",
      fullPage: true,
    });
  await page.route("**/compare*", (r) =>
    r.fulfill({ json: sample("comparison_success") }),
  );
  const fits = async () =>
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth),
    ).toBeLessThanOrEqual(360);
  await fits();
  await page.getByRole("link", { name: "Continue", exact: true }).click();
  await page.getByRole("link", { name: "Continue to spots" }).click();
  await action(page).click();
  await page.getByRole("link", { name: "Compare", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Compare spots" })).toBeVisible();
  await fits();
});
test("planner fits narrow phones through desktop widths", async ({ page }) => {
  await page.goto("/#shade");
  await page.getByText(/AutoShadow · Check/).click();
  for (const width of [320, 360, 375, 390, 414, 430, 768, 1024, 1280, 1440, 1920]) {
    await page.setViewportSize({ width, height: 850 });
    await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
    await expect(action(page)).toBeVisible();
  }
});
test("validation with no published evidence", async ({ page }) => {
  await page.route("**/validation/summary", (r) =>
    r.fulfill({ json: sample("validation_summary") }),
  );
  await page.getByText("Method & evidence").click();
  await expect(page.getByText(/No validation evidence/)).toBeVisible();
});
test("map or accessible fallback", async ({ page }) => {
  await page.route("https://tile.openstreetmap.org/**", (r) => r.abort());
  await page.getByText("Choose on map").click();
  await expect(
    page
      .getByRole("group", { name: "Drying spot map" }).locator(".maplibregl-canvas")
      .or(page.getByText(/Map unavailable/))
      .first(),
  ).toBeVisible({ timeout: 15000 });
});

if (process.env.LIVE_API)
  test("live integration", async ({ page }) => {
    test.skip(!process.env.LIVE_API);
    await page.getByText("Method & evidence").click();
    await expect(
      page.getByRole("heading", { name: "Validation evidence" }),
    ).toBeVisible();
    await page.getByText("Back to planner").click();
    if (process.env.LIVE_CITY)
      await page.getByRole("combobox").selectOption(process.env.LIVE_CITY);
    const response = page.waitForResponse(
      (r) => new URL(r.url()).pathname.endsWith("/compare") && r.request().method() === "POST",
    );
    await action(page).click();
    const r = await response;
    expect(r.status(), await r.text()).toBe(200);
    await expect(page.getByText("Compare spots")).toBeVisible();
    await expect(page.getByRole("slider")).toBeVisible();
    if (process.env.SCREEN_DIR)
      await page.screenshot({
        path: process.env.SCREEN_DIR + "/forecast.png",
        fullPage: true,
      });
  });

test("changing cities cancels a pending comparison", async ({ page }) => {
  let release = () => {};
  const pending = new Promise<void>((resolve) => { release = resolve; });
  await page.route("**/compare*", async (route) => {
    await pending;
    await route.abort().catch(() => {});
  });
  const request = page.waitForRequest("**/compare*");
  await action(page).click();
  await request;
  await expect(page.getByRole("status")).toContainText("Checking sunlight");
  await page.getByLabel("Choose a city", { exact: true }).selectOption("Mumbai");
  release();
  await expect(action(page)).toBeEnabled();
  await expect(page.getByRole("status")).toHaveCount(0);
});
