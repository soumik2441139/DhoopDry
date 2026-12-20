import { test, expect, type Locator, type Page } from "@playwright/test";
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
  await page.route("**/compare*", async (route) => {
    await processing;
    await route.fulfill({ json: fixture("comparison_success") });
  });
  await page.goto("/");
  await screenshot(page, "390-welcome");
  await page.getByRole("link", { name: "Continue", exact: true }).click();
  await expect(page).toHaveURL(/#location$/);
  await page.getByLabel("Choose a city").selectOption("Delhi");
  await expect(page.getByRole("heading", { name: "Shade assessment" })).not.toBeVisible();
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
  await expect(page.getByLabel("Choose a city")).not.toBeVisible();
  await page.goBack();
  await expect(page).toHaveURL(/#spots$/);
  await expect(page.getByLabel("Choose a city")).not.toBeVisible();
  await nav.getByRole("link", { name: "Location" }).click();
  await expect(page.getByLabel("Choose a city")).toHaveValue("Delhi");
  await nav.getByRole("link", { name: "Spots" }).click();
  await page.getByRole("button", { name: "Find drying window" }).click();
  await expect(page.getByRole("status")).toContainText(
    "Checking sunlight and weather",
  );
  await screenshot(page, "390-processing");
  finish();
  await expect(page).toHaveURL(/#recommendation$/);
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Rooftop");
  await screenshot(page, "390-recommendation-synthetic");
  await page.getByRole("link", { name: "Recommendation details" }).click();
  await expect(page.getByRole("heading", { name: "What drives this score" })).toBeVisible();
  await screenshot(page, "390-recommendation-detail-synthetic");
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

test("Advisor asks only after explicit intent and displays the deterministic reply", async ({ page }) => {
  const result = fixture("comparison_success");
  result.advisor_reference = "test-reference";
  await page.route("**/compare*", (route) => {
    expect(new URL(route.request().url()).searchParams.get("include_advisor")).toBe("true");
    return route.fulfill({ json: result });
  });
  let questions = 0;
  await page.route("**/advisor", (route) => {
    questions++;
    expect(route.request().postDataJSON()).toEqual({
      analysis_reference: "test-reference",
      topic: "sunlight",
    });
    return route.fulfill({
      json: {
        summary: "The rooftop receives more sunlight during the forecast window.",
        comparison: result.comparison,
        reasons: [{ evidence_id: "sun", text: "Direct sunlight is available." }],
        warnings: [],
        uncertainty: "Shade geometry is incomplete.",
        actions: ["Check local obstructions."],
        suggested_topics: [],
        generation_source: "deterministic_fallback",
        model_id: null,
      },
    });
  });
  await page.goto("/#spots");
  await page.getByLabel("Enable Advisor explanations for this forecast").check();
  await page.getByRole("button", { name: "Find drying window" }).click();
  await page.getByRole("link", { name: "Drying Advisor" }).click();
  await expect(page.getByRole("heading", { name: "Drying Advisor" })).toBeVisible();
  expect(questions).toBe(0);
  await page.getByRole("button", { name: "What changes the sunlight?" }).click();
  await expect(page.getByRole("heading", { name: "Forecast explanation" })).toBeVisible();
  await expect(page.getByText("Shade geometry is incomplete.")).toBeVisible();
  await screenshot(page, "390-advisor-fallback");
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
  saved.geometry_provenance = {
    ...saved.geometry_provenance,
    source: "skyscan",
    classification: "sensor_estimated",
  };
  const measured = [
    { azimuth_deg: 0, elevation_deg: 5 },
    { azimuth_deg: 90, elevation_deg: 12 },
    { azimuth_deg: 180, elevation_deg: 19 },
  ];
  let posts = 0;
  await page.route(/\/skyscan\/profile\?preserve_gaps=true$/, (route) => {
    const body = route.request().postDataJSON();
    if (posts)
      expect(body.orientation_calibration).toContain(
        "Includes saved user-supplied skyline samples",
      );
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
  const review = page.locator("#horizon");
  await expect(review.getByText(/3 recorded bearings/)).toBeVisible();
  await expect(
    review.getByText("skyscan · user-supplied horizon estimates"),
  ).toBeVisible();
  await review.getByLabel("Review bearing").selectOption("90");
  await expect(review.getByText(/Obstruction angle 12°/)).toBeVisible();
  await expect(page.getByRole("heading", { name: "Horizon profile" })).toBeVisible();
  await screenshot(page, "390-horizon-review-synthetic");
  await page.getByRole("link", { name: "Back to shade assessment" }).click();
  await page.getByRole("button", { name: "Calibrate Rooftop" }).click();
  await expect(
    page.getByText(/Recorded directions: 0°, 90°, 180°/),
  ).toBeVisible();
  await page.getByRole("button", { name: /0° → 5° · Edit/ }).click();
  await page.getByLabel("Elevation °").fill("8");
  await page.getByRole("button", { name: "Save correction" }).click();
  await page.getByRole("button", { name: "Apply horizon" }).click();
  await expect(page.getByText(/Horizon applied/)).toBeVisible();
  expect(posts).toBe(2);
});

test("Stitch spot controls send selected orientation and restore saved settings", async ({ page }) => {
  await page.route("**/compare*", (route) => {
    expect(route.request().postDataJSON().spots[0]).toMatchObject({
      spot_id: "roof", observer_height_m: 6, orientation_deg: 90,
    });
    return route.fulfill({ json: fixture("comparison_success") });
  });
  await page.goto("/#spots");
  await page.getByRole("button", { name: "East", exact: true }).click();
  await page.getByRole("button", { name: "Second floor, about 6 metres" }).click();
  await page.getByRole("link", { name: "Saved spot settings" }).click();
  await page.getByRole("button", { name: "Save settings for Rooftop" }).click();
  await expect(page.getByRole("status")).toContainText("saved on this device");
  await screenshot(page, "390-saved-spots");
  await page.reload();
  await page.getByRole("button", { name: "Use Rooftop" }).click();
  await expect(page.getByRole("button", { name: "East", exact: true })).toHaveAttribute("aria-pressed", "true");
  await page.getByRole("button", { name: "Find drying window" }).click();
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Rooftop");
});

test("browser sound and vibration respect independent feedback controls", async ({ page }) => {
  await page.addInitScript(() => {
    const counter = { sound: 0, vibration: 0 };
    Object.assign(window, { feedbackCalls: counter });
    Object.defineProperty(window, "AudioContext", { value: class {
      state = "running";
      currentTime = 0;
      destination = {};
      createOscillator() {
        return {
          frequency: { value: 0 }, connect() {}, disconnect() {},
          start() { counter.sound++; }, stop() {},
        };
      }
      createGain() {
        return {
          gain: { setValueAtTime() {}, exponentialRampToValueAtTime() {} },
          connect() {}, disconnect() {},
        };
      }
    } });
    Object.defineProperty(navigator, "vibrate", { value: () => {
      counter.vibration++;
      return true;
    } });
  });
  const counts = () => page.evaluate(() => Reflect.get(window, "feedbackCalls"));
  await page.route("**/validation/summary", (route) => route.fulfill({ json: fixture("validation_summary") }));
  await page.goto("/");
  await page.getByRole("button", { name: "Method & evidence" }).click();
  const sounds = page.getByLabel("Interaction sounds");
  const haptics = page.getByLabel("Haptic feedback");
  await expect(sounds).not.toBeChecked();
  await expect(haptics).not.toBeChecked();
  await sounds.check();
  const theme = page.getByRole("button", { name: "Night theme" });
  await theme.click();
  await expect.poll(async () => (await counts()).sound).toBeGreaterThan(0);
  expect((await counts()).vibration).toBe(0);
  await sounds.uncheck();
  await haptics.check();
  const priorSounds = (await counts()).sound;
  await expect(async () => {
    await theme.click();
    expect((await counts()).vibration).toBeGreaterThan(0);
  }).toPass();
  expect((await counts()).sound).toBe(priorSounds);
  await page.reload();
  await expect(haptics).toBeChecked();
  await expect(sounds).not.toBeChecked();
});

test("Android Back returns to the previous screen and cancels an active comparison", async ({ page }) => {
  await page.addInitScript((result) => {
    const pending: (() => void)[] = [];
    const calls = { exits: 0, taps: 0 };
    Object.assign(window, {
      androidBridge: {},
      nativeBackTest: calls,
      pendingNativeForecasts: pending,
      Capacitor: {
        PluginHeaders: [
          { name: "App", methods: [
            { name: "addListener", rtype: "callback" },
            { name: "removeListener", rtype: "promise" },
            { name: "exitApp", rtype: "promise" },
          ] },
          { name: "CapacitorHttp", methods: [{ name: "request", rtype: "promise" }] },
          { name: "DhoopDryFeedback", methods: [{ name: "tap", rtype: "promise" }] },
        ],
        nativeCallback: (_plugin: string, _method: string, _options: unknown, callback: (data: unknown) => void) => {
          Object.assign(window, { pressAndroidBack: () => callback({ canGoBack: true }) });
          return "back-button-listener";
        },
        nativePromise: async (plugin: string, method: string) => {
          if (plugin === "App" && method === "exitApp") calls.exits++;
          if (plugin === "DhoopDryFeedback" && method === "tap") calls.taps++;
          if (plugin === "CapacitorHttp") {
            return new Promise((resolve) => pending.push(() => resolve({ status: 200, data: result })));
          }
        },
      },
    });
  }, fixture("comparison_success"));

  await page.goto("/");
  await page.waitForFunction(() => typeof Reflect.get(window, "pressAndroidBack") === "function");
  await page.getByRole("link", { name: "Continue to onboarding" }).click();
  await page.getByRole("link", { name: "Continue", exact: true }).click();
  const back = () => page.evaluate(() => Reflect.get(window, "pressAndroidBack")());
  await back();
  await expect(page.getByRole("heading", { name: "Same weather. Different sunlight." })).toBeVisible();
  await page.getByRole("link", { name: "Continue", exact: true }).click();
  await page.getByRole("link", { name: "Continue to spots" }).click();
  await page.getByRole("button", { name: "Find drying window" }).click();
  await expect(page.getByRole("status")).toContainText("Checking sunlight");
  await expect.poll(() => page.evaluate(() => Reflect.get(window, "pendingNativeForecasts").length)).toBe(1);
  await back();
  await expect(page.getByRole("button", { name: "Find drying window" })).toBeEnabled();
  await expect(page).toHaveURL(/#spots$/);
  await page.evaluate(() => Reflect.get(window, "pendingNativeForecasts")[0]());
  await expect(page.getByRole("heading", { name: "Rooftop", exact: true })).toHaveCount(0);
  const calls = await page.evaluate(() => Reflect.get(window, "nativeBackTest"));
  expect(calls.exits).toBe(0);
  expect(calls.taps).toBeGreaterThan(0);
});

test("clearing and re-entering identical SkyScan readings does not report reuse", async ({
  page,
}) => {
  const measured = [5, 12, 19].map((elevation_deg, i) => ({
    azimuth_deg: i * 90,
    elevation_deg,
  }));
  const original = fixture("skyscan_profile");
  const saved = {
    ...original,
    horizon: {
      ...original.horizon,
      model_version: "horizon-skyscan-sparse-1",
      samples: measured,
    },
  };
  const submissions: string[] = [];
  await page.route(/\/skyscan\/profile\?preserve_gaps=true$/, (route) => {
    const body = route.request().postDataJSON();
    expect(body.samples).toEqual(measured);
    submissions.push(body.orientation_calibration);
    return route.fulfill({ json: saved });
  });
  const enterReadings = async () => {
    for (const sample of measured) {
      await page.getByLabel("Elevation °").fill(String(sample.elevation_deg));
      await page.getByRole("button", { name: "Save direction" }).click();
    }
  };
  await page.goto("/#shade");
  await page.getByText(/SkyScan ·/).click();
  const calibrate = page.getByRole("button", { name: "Calibrate Rooftop" });
  const apply = page.getByRole("button", { name: "Apply horizon" });
  await calibrate.click();
  await enterReadings();
  await apply.click();
  await calibrate.click();
  await expect(
    page.getByText(/Recorded directions: 0°, 90°, 180°/),
  ).toBeVisible();
  page.once("dialog", (dialog) => dialog.accept());
  await page.getByRole("button", { name: "Clear scan" }).click();
  await expect(apply).toBeDisabled();
  await enterReadings();
  await apply.click();
  await expect(calibrate).toBeVisible();
  expect(submissions).toEqual(
    Array(2).fill(
      "Manual true-north bearing and skyline elevation entered by user",
    ),
  );
});

function contrast(locator: Locator, chartBar = false) {
  return locator.evaluate((node, isBar) => {
    const luminance = (color: string) => {
      const [red, green, blue] = (color.match(/\d+(?:\.\d+)?/g) ?? [])
        .slice(0, 3)
        .map((part) => {
          const value = Number(part) / 255;
          return value <= 0.04045
            ? value / 12.92
            : ((value + 0.055) / 1.055) ** 2.4;
        });
      return 0.2126 * red + 0.7152 * green + 0.0722 * blue;
    };
    const style = getComputedStyle(node);
    const a = luminance(isBar ? style.backgroundColor : style.color);
    const b = luminance(
      isBar && node.parentElement
        ? getComputedStyle(node.parentElement).backgroundColor
        : style.backgroundColor,
    );
    return (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
  }, chartBar);
}

test("welcome art, rain alerts, and unknown radiation remain legible in night theme", async ({
  page,
}) => {
  const comparison = fixture("comparison_success");
  comparison.comparison.window.rain.rain_possible = true;
  comparison.spots[0].hourly_exposure[0].sunlit = null;
  await page.route("**/compare*", (route) =>
    route.fulfill({ json: comparison }),
  );
  await page.goto("/");
  const theme = page.getByRole("button", { name: "Night theme" });
  await theme.click();
  for (const width of [360, 390, 412, 600, 768]) {
    await page.setViewportSize({ width, height: 900 });
    const copy = await page.locator(".stitch-onboarding h1").boundingBox();
    const illustration = await page
      .locator(".stitch-onboarding img")
      .boundingBox();
    expect(copy && illustration && illustration.y + illustration.height <= copy.y).toBe(
      true,
    );
  }
  await page.setViewportSize({ width: 768, height: 900 });
  await screenshot(page, "768-night-welcome");
  await page.getByRole("link", { name: "Continue", exact: true }).click();
  await page.getByRole("link", { name: "Continue to spots" }).click();
  await page.getByRole("button", { name: "Find drying window" }).click();
  const alert = page
    .getByRole("alert")
    .filter({ hasText: "Rain may affect this drying window" });
  await expect(alert).toBeVisible();
  expect(await contrast(alert)).toBeGreaterThanOrEqual(4.5);
  await screenshot(page, "768-night-rain-alert");
  await theme.click();
  expect(await contrast(alert)).toBeGreaterThanOrEqual(4.5);
  await theme.click();
  await page.getByRole("link", { name: "Hourly", exact: true }).click();
  const chart = page.getByRole("group", {
    name: "Estimated horizontal radiation by forecast hour",
  });
  const unknown = chart.locator('[data-radiation="unknown"]').first();
  await expect(unknown).toBeVisible();
  expect(await contrast(unknown, true)).toBeGreaterThanOrEqual(3);
  await theme.click();
  expect(await contrast(unknown, true)).toBeGreaterThanOrEqual(3);
});
