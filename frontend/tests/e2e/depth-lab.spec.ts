// /lab/depth: test route for the 2.5D engine. Checks the no-index contract, the poster-first paint,
// the DOM headline for assistive tech, the Motion Off fallback and the no-WebGL path.
import { expect, test } from "@playwright/test";
import copy from "../../lib/i18n/overview.en.json";

const headline = copy.chapters.ch01.headline;

test("lab is noindex, paints the poster and keeps the headline in the DOM", async ({ page }) => {
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.goto("/lab/depth?scene=test-lab");
  await expect(page.locator('meta[name="robots"]')).toHaveAttribute("content", /noindex/);
  const poster = page.locator("main img").first();
  await expect(poster).toHaveAttribute("src", /\/overview\/scenes\/test-lab\/poster\.avif$/);
  await expect(page.getByRole("heading", { level: 1, name: headline })).toBeAttached();
  expect(errors).toEqual([]);
});

test("no WebGL → poster + visible DOM headline", async ({ page }) => {
  await page.goto("/lab/depth?scene=test-lab&nowebgl=1");
  await expect(page.locator("canvas")).toHaveCount(0);
  await expect(page.getByRole("heading", { level: 1, name: headline })).toBeVisible();
});

test("Motion Off removes Play/Pause and keeps the scene readable", async ({ page }) => {
  await page.goto("/lab/depth?scene=test-lab");
  const toggle = page.getByRole("button", { name: /^Motion:/ });
  await toggle.click();
  await expect(toggle).toHaveAttribute("aria-pressed", "true");
  await expect(page.getByRole("button", { name: /Pause motion|Play motion/ })).toHaveCount(0);
  await toggle.click();
  await expect(toggle).toHaveAttribute("aria-pressed", "false");
});

test("unknown or malformed scene ids 404", async ({ page }) => {
  const r = await page.goto("/lab/depth?scene=..%2Fsecret");
  expect(r?.status()).toBe(404);
});
