import { expect, test } from "./signed-in";

test("the live map does not depend on the downloaded regional extract", async ({ page }) => {
  await page.route("**/regional/**", (r) => r.fulfill({ status: 404 }));
  await page.goto("/app/maps?mode=live");
  await expect(page.locator("[data-loaded='1']")).toBeVisible({ timeout: 25_000 });
  await expect(page.getByRole("radio", { name: "Demo Fields" })).toHaveCount(0);
  await expect(page.getByText("pnpm maps:refresh")).toHaveCount(0);
});

test("a failed weather source says so and shows no numbers", async ({ page }) => {
  await page.route("**/api/weather**", (r) => r.fulfill({ status: 502 }));
  // refused by our server, the browser asks the weather service itself
  await page.route("https://*.open-meteo.com/**", (r) => r.abort());
  await page.goto("/app/farm/weather");
  await expect(page.getByText("The weather did not load")).toBeVisible();
  await expect(page.locator("#wx-hours")).toHaveCount(0);
});

test("live pages do not scroll sideways", async ({ page }) => {
  test.setTimeout(90_000); // the test browser draws the map without a graphics chip
  for (const path of ["/app/maps?mode=live", "/app/farm/weather", "/app/today"]) {
    await page.goto(path);
    await page.waitForTimeout(3000);
    expect(await page.evaluate(() => document.documentElement.scrollWidth), path).toBeLessThanOrEqual(page.viewportSize()!.width + 1);
  }
});
