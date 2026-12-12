import { expect, test } from "@playwright/test";

test("missing map layers are explained, not left blank", async ({ page }) => {
  await page.route("**/regional/**", (r) => r.fulfill({ status: 404 }));
  await page.goto("/app/maps?mode=live");
  await expect(page.getByText("pnpm maps:refresh")).toBeVisible();
});

test("a failed weather source says so and shows no numbers", async ({ page }) => {
  await page.route("**/api/weather**", (r) => r.fulfill({ status: 502 }));
  await page.goto("/app/farm/weather");
  await expect(page.getByText("Live weather could not be loaded.")).toBeVisible();
  await expect(page.locator(".kpi")).toHaveCount(0);
});

test("live pages do not scroll sideways", async ({ page }) => {
  for (const path of ["/app/maps?mode=live", "/app/farm/weather", "/app/today"]) {
    await page.goto(path);
    await page.waitForTimeout(3000);
    expect(await page.evaluate(() => document.documentElement.scrollWidth), path).toBeLessThanOrEqual(page.viewportSize()!.width + 1);
  }
});
