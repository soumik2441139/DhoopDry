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
  await page.route("**/compare", (r) => {
    expect(r.request().postDataJSON().location.latitude).toBe(22);
    return r.fulfill({ json: sample("comparison_success") });
  });
  await action(page).click();
  await expect(page.locator("h1")).toHaveText("Rooftop");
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
test("scrubbing the hourly suitability leaves the best-window score stable", async ({
  page,
}) => {
  await page.route("**/compare", (route) =>
    route.fulfill({ json: sample("comparison_success") }),
  );
  await action(page).click();
  const hourly = page.getByText(/Hourly drying suitability/);
  await expect(hourly).toContainText("0.75");
  await page.getByRole("slider").press("End");
  await expect(hourly).toContainText("0.85");
  await expect(
    page.getByRole("button", { name: /Rooftop · score/ }),
  ).toContainText("0.80");
  await expect(page.locator("h1")).toHaveText("Rooftop");
});
test("mobile city selection works with geolocation denied", async ({
  page,
  context,
}) => {
  await page.setViewportSize({ width: 360, height: 800 });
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
  await page.route("**/compare", (route) => {
    expect(route.request().postDataJSON().location).toEqual({
      latitude: 28.6139,
      longitude: 77.209,
    });
    return route.fulfill({ json: sample("comparison_success") });
  });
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
  await page.route("**/compare", (route) => route.fulfill({ json }));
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
  await page.route("**/compare", (route) => route.fulfill({ json }));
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
    await page.route("**/compare", (route) => route.fulfill({ json }));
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
  await page.route("**/compare", (route) => {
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
    await page.route("**/compare", (r) => r.fulfill({ status: 503, json }));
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
test("camera assisted sample requires review and can be discarded", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.getByText(/SkyScan ·/).click();
  await page.getByText("Calibrate Rooftop").click();
  await page.evaluate(() => {
    Object.defineProperty(navigator.mediaDevices, "getUserMedia", {
      configurable: true,
      value: async () => new MediaStream(),
    });
    Object.defineProperty(window, "DeviceOrientationEvent", {
      configurable: true,
      value: class extends Event {},
    });
  });
  await page.getByRole("button", { name: "Camera & compass" }).click();
  await page.evaluate(() => {
    const event = new Event("deviceorientationabsolute");
    Object.assign(event, { absolute: true, alpha: 310, beta: 102, gamma: 0 });
    window.dispatchEvent(event);
  });
  await page.getByRole("button", { name: "Use approximate reading" }).click();
  await expect(page.getByLabel("Direction °")).toHaveValue("50");
  await expect(page.getByLabel("Elevation °")).toHaveValue("12");
  await expect(page.getByRole("button", { name: "Save direction" })).toBeDisabled();
  await page.getByLabel(/I checked the suggested bearing/).check();
  await page.getByRole("button", { name: "Save direction" }).click();
  await expect(page.getByText(/Measured directions: 50°/)).toBeVisible();
  await page.getByRole("button", { name: "Discard 50° measurement" }).click();
  await expect(page.getByText(/Measured directions: 50°/)).toHaveCount(0);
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
  await page.route("**/compare", (r) =>
    r.fulfill({ json: sample("comparison_success") }),
  );
  const fits = async () =>
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth),
    ).toBeLessThanOrEqual(360);
  await fits();
  await action(page).click();
  await expect(page.getByText("Compare spots")).toBeVisible();
  await fits();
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
      .locator(".maplibregl-canvas")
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
      (r) => r.url().endsWith("/compare") && r.request().method() === "POST",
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
  await page.route("**/compare", () => {});
  const request = page.waitForRequest("**/compare");
  await action(page).click();
  await request;
  await expect(page.getByRole("status")).toContainText("Checking sunlight");
  await page.getByRole("combobox").selectOption("Mumbai");
  await expect(action(page)).toBeEnabled();
  await expect(page.getByRole("status")).toHaveCount(0);
});
