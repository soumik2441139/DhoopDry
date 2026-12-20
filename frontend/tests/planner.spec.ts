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
    .getByLabel("Location", { exact: true })
    .selectOption("Coordinates");
  await page.getByLabel("Latitude").fill("22");
  await page.route("**/analyze", (r) => {
    expect(r.request().postDataJSON().location.latitude).toBe(22);
    return r.fulfill({ json: sample("analysis_success") });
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
test("permission denied", async ({ page }) => {
  await page.evaluate(() =>
    Object.defineProperty(navigator.geolocation, "getCurrentPosition", {
      value: (_: unknown, deny: () => void) => deny(),
    }),
  );
  await page.getByRole("button", { name: "Locate me" }).click();
  await expect(page.getByRole("alert")).toContainText("Select a city");
  await page.getByRole("combobox").selectOption("Delhi");
  await expect(action(page)).toBeEnabled();
});
test("job polling", async ({ page }) => {
  await page.route("**/analyze", (r) =>
    r.fulfill({ status: 202, json: sample("job_accepted") }),
  );
  await page.route("**/jobs/*", (r) =>
    r.fulfill({ json: sample("job_completed") }),
  );
  await action(page).click();
  await expect(page.getByRole("status")).toContainText("Queued");
  await expect(page.locator("h1")).toHaveText("Rooftop");
});
for (const name of ["weather_provider_failure", "missing_building_geometry"]) {
  test(name, async ({ page }) => {
    const json = sample(name);
    await page.route("**/analyze", (r) => r.fulfill({ status: 503, json }));
    await action(page).click();
    await expect(page.getByRole("alert")).toContainText(json.message);
    await expect(action(page)).toBeEnabled();
  });
}
test("manual SkyScan", async ({ page }) => {
  await page.route("**/skyscan/profile", (r) => {
    expect(r.request().postDataJSON().samples).toHaveLength(3);
    return r.fulfill({ json: sample("skyscan_profile") });
  });
  await page.getByText(/SkyScan ·/).click();
  await page.getByText("Calibrate Rooftop").click();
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
  for (const el of [5, 10, 20]) {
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
  await page.getByLabel(/Measurement uncertainty/).fill("4");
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
  await page.route("**/skyscan/profile", (route) => {
    const body = route.request().postDataJSON();
    expect(body.orientation_calibration).toContain("Manual true-north");
    expect(body.samples).toHaveLength(3);
    return route.fulfill({ json: sample("skyscan_profile") });
  });
  for (const elevation of [5, 10, 20]) {
    await page.getByLabel("Elevation °").fill(String(elevation));
    await page.getByRole("button", { name: "Save direction" }).click();
  }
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
  await page.route("**/analyze", (r) =>
    r.fulfill({ json: sample("analysis_success") }),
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
      (r) => r.url().endsWith("/analyze") && r.request().method() === "POST",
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

test("changing cities cancels a queued analysis", async ({ page }) => {
  await page.route("**/analyze", (r) =>
    r.fulfill({ status: 202, json: sample("job_accepted") }),
  );
  await action(page).click();
  await expect(page.getByRole("status")).toContainText("Queued");
  await page.getByRole("combobox").selectOption("Mumbai");
  await expect(action(page)).toBeEnabled();
  await expect(page.getByRole("status")).toHaveCount(0);
});
