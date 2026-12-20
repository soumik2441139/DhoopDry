import { test, expect, type Page } from "@playwright/test";
import { readFileSync } from "node:fs";

const fixture = (name: string) =>
  JSON.parse(readFileSync(`../fixtures/${name}.json`, "utf8")).data;
async function screenshot(page: Page, name: string) {
  if (process.env.SCREEN_DIR)
    await page.screenshot({ path: `${process.env.SCREEN_DIR}/${name}.png` });
}

test.use({
  viewport: { width: 390, height: 844 },
  isMobile: true,
  hasTouch: true,
});

test("Stitch navigation preserves setup, result, and selected forecast hour", async ({
  page,
}) => {
  await page.route("**/validation/summary", (route) =>
    route.fulfill({ json: fixture("validation_summary") }),
  );
  let finish = () => {};
  const processing = new Promise<void>((resolve) => {
    finish = resolve;
  });
  await page.route("**/compare", async (route) => {
    await processing;
    await route.fulfill({ json: fixture("comparison_success") });
  });
  await page.goto("/");
  await screenshot(page, "390-welcome");
  await page.getByRole("link", { name: "Plan a drying window" }).click();
  await expect(page).toHaveURL(/#location$/);
  await page.getByLabel("Choose a city").selectOption("Delhi");
  await screenshot(page, "390-location");
  await page.getByRole("button", { name: "Choose on map" }).click();
  await page.getByRole("link", { name: "Go to map and pins" }).click();
  await expect(
    page.getByRole("heading", { name: "Confirm your map pins" }),
  ).toBeInViewport();
  await expect(
    page
      .locator(".maplibregl-canvas")
      .or(page.getByText(/Map unavailable/))
      .first(),
  ).toBeVisible();
  await screenshot(page, "390-map");
  const nav = page.getByRole("navigation", { name: "Mobile navigation" });
  await nav.getByRole("link", { name: "Spots" }).click();
  await expect(page).toHaveURL(/#spots$/);
  await expect(nav.getByRole("link", { name: "Spots" })).toHaveAttribute(
    "aria-current",
    "location",
  );
  await screenshot(page, "390-spots");
  await nav.getByRole("link", { name: "Shade" }).click();
  await expect(
    page.getByRole("heading", { name: "Shade assessment" }),
  ).toBeInViewport();
  await page.goBack();
  await expect(page).toHaveURL(/#spots$/);
  await expect(page.getByLabel("Choose a city")).toHaveValue("Delhi");
  await page.getByRole("button", { name: "Find drying window" }).click();
  await expect(page.getByRole("status")).toContainText(
    "Checking sunlight and weather",
  );
  await screenshot(page, "390-processing");
  finish();
  await expect(page).toHaveURL(/#recommendation$/);
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Rooftop");
  await screenshot(page, "390-recommendation-synthetic");
  await nav.getByRole("link", { name: "Compare", exact: true }).click();
  await expect(
    page.getByRole("heading", { name: "Compare spots" }),
  ).toBeInViewport();
  await screenshot(page, "390-comparison-synthetic");
  await nav.getByRole("link", { name: "Hourly" }).click();
  const hour = page.getByRole("slider", { name: "Forecast hour" });
  await hour.focus();
  await hour.press("End");
  await expect(page.getByText(/Hourly drying suitability/)).toContainText(
    "0.85",
  );
  await screenshot(page, "390-hourly-synthetic");
  await page.getByRole("button", { name: "Method & evidence" }).click();
  await expect(
    page.getByRole("heading", { name: "Scientific insights" }),
  ).toBeVisible();
  await screenshot(page, "390-insights-synthetic");
  await page.getByRole("button", { name: "Back to planner" }).click();
  await expect(page).toHaveURL(/#hourly$/);
  await expect(page.getByText(/Hourly drying suitability/)).toContainText(
    "0.85",
  );
  const skip = page.getByRole("link", { name: "Skip to content" });
  await skip.focus();
  await skip.press("Enter");
  await expect(page.getByRole("main")).toBeFocused();
  await expect(page).toHaveURL(/#hourly$/);
  await page.getByRole("button", { name: "Night theme" }).click();
  await expect(
    page.getByRole("button", { name: "Night theme" }),
  ).toHaveAttribute("aria-pressed", "true");
  await expect(page.locator("html")).toHaveClass(/night-theme/);
  await screenshot(page, "390-hourly-night-synthetic");
});

test("Shade fallback and SkyScan horizon review preserve raw bearings", async ({
  page,
}) => {
  await page.route("**/horizon/evidence", (route) =>
    route.fulfill({
      status: 503,
      json: {
        code: "missing_geometry",
        message: "Building data is not configured",
      },
    }),
  );
  let saved = fixture("skyscan_profile");
  const measured = [
    { azimuth_deg: 0, elevation_deg: 5 },
    { azimuth_deg: 90, elevation_deg: 12 },
    { azimuth_deg: 180, elevation_deg: 19 },
  ];
  let posts = 0;
  await page.route(/\/skyscan\/profile\?preserve_gaps=true$/, (route) => {
    const body = route.request().postDataJSON();
    expect(
      body.samples.map(
        ({ azimuth_deg, elevation_deg }: (typeof measured)[number]) => ({
          azimuth_deg,
          elevation_deg,
        }),
      ),
    ).toEqual(
      posts++
        ? [
            { azimuth_deg: 90, elevation_deg: 12 },
            { azimuth_deg: 180, elevation_deg: 19 },
            { azimuth_deg: 0, elevation_deg: 8 },
          ]
        : measured,
    );
    saved = {
      ...saved,
      horizon: {
        ...saved.horizon,
        samples: body.samples,
        model_version: "horizon-skyscan-sparse-1",
        sky_view_factor: null,
      },
    };
    return route.fulfill({ json: saved });
  });
  await page.goto("/#shade");
  await page.getByText(/AutoShadow · Check/).click();
  await page
    .getByRole("button", { name: "Check automatic shade for Rooftop" })
    .click();
  await expect(page.getByRole("alert")).toContainText(
    "Detailed shade is unavailable",
  );
  await expect(
    page.getByRole("button", { name: "Find drying window" }),
  ).toBeEnabled();
  await screenshot(page, "390-shade-unavailable-synthetic");
  await page.getByText(/SkyScan ·/).click();
  await page.getByRole("button", { name: "Calibrate Rooftop" }).click();
  await expect(
    page.getByRole("group", { name: "Measure the skyline" }),
  ).toBeVisible();
  await screenshot(page, "390-skyscan-manual");
  for (const sample of measured) {
    await page.getByLabel("Elevation °").fill(String(sample.elevation_deg));
    await page.getByRole("button", { name: "Save direction" }).click();
  }
  await page.getByRole("button", { name: "Apply horizon" }).click();
  await page.getByText("Review rooftop horizon").click();
  await expect(page.getByText(/3 measured bearings/)).toBeVisible();
  await page.getByLabel("Review bearing").selectOption("90");
  await expect(page.getByText(/Obstruction angle 12°/)).toBeVisible();
  await page.getByText("Review rooftop horizon").scrollIntoViewIfNeeded();
  await screenshot(page, "390-horizon-review-synthetic");
  await page.getByRole("button", { name: "Calibrate Rooftop" }).click();
  await expect(
    page.getByText(/Measured directions: 0°, 90°, 180°/),
  ).toBeVisible();
  await page.getByRole("button", { name: /0° → 5° · Edit/ }).click();
  await page.getByLabel("Elevation °").fill("8");
  await page.getByRole("button", { name: "Save correction" }).click();
  await page.getByRole("button", { name: "Apply horizon" }).click();
  await expect(page.getByText(/Horizon applied/)).toBeVisible();
  expect(posts).toBe(2);
});
