import { expect, test } from "@playwright/test";

test("Advisor waits for intent, deduplicates, and resets with the analysis", async ({ page }) => {
  const sent: object[] = [];
  let complete = () => {};
  const first = new Promise<void>((resolve) => { complete = resolve; });
  await page.route("**/advisor", async (route) => {
    sent.push(route.request().postDataJSON());
    if (sent.length === 1) {
      await first;
      await route.fulfill({ json: { generation_source: "deterministic_fallback" } });
    } else {
      await route.fulfill({ status: 503, json: { message: "Drying advice is unavailable" } });
    }
  });
  await page.goto("/");
  await page.addScriptTag({ url: "/tests/fixtures/advisor-harness.tsx", type: "module" });
  const status = page.getByTestId("advisor-hook-state");
  await expect(status).toHaveText("disabled");
  await page.getByRole("button", { name: "Ask about evidence" }).click();
  expect(sent).toHaveLength(0);
  await page.getByRole("button", { name: "Set first analysis" }).click();
  await expect(status).toHaveText("idle");
  expect(sent).toHaveLength(0);
  await page.getByRole("button", { name: "Ask about evidence" }).click();
  await expect(status).toHaveText("loading");
  await expect.poll(() => sent.length).toBe(1);
  complete();
  await expect(status).toHaveText("ready");
  await expect(page.getByTestId("advisor-hook-source")).toHaveText("deterministic_fallback");
  await page.getByRole("button", { name: "Set second analysis" }).click();
  await expect(status).toHaveText("idle");
  await expect(page.getByTestId("advisor-hook-source")).toBeEmpty();
  await page.getByRole("button", { name: "Ask about evidence" }).click();
  await expect(status).toHaveText("error");
  expect(sent).toEqual([
    { analysis_reference: "a".repeat(32), topic: "reliability" },
    { analysis_reference: "b".repeat(32), topic: "reliability" },
  ]);
});
