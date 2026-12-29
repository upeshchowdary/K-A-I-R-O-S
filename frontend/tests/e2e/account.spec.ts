import AxeBuilder from "@axe-core/playwright";
import { expect, test } from "@playwright/test";

// Whether accounts are set up differs from copy to copy: these hold in both.
for (const [path, title] of [["/sign-in", /Sign in|New password/], ["/sign-up", /Create an account/], ["/forgot", /New password/]] as const) test(`${path} opens, reads well and fits`, async ({ page }) => {
  await page.goto(path); await expect(page).toHaveTitle(title); await expect(page.getByRole("heading", { level: 1 })).toBeVisible(); await page.waitForTimeout(1500);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true); expect((await new AxeBuilder({ page }).analyze()).violations.map((v) => v.id)).toEqual([]);
});
test("the front page leads to signing in", async ({ page, isMobile }) => { await page.goto("/"); if (isMobile) await page.getByRole("button", { name: "Menu" }).click(); await page.getByRole("link", { name: "Sign in" }).first().click(); await expect(page).toHaveURL(/\/sign-in/); });
test("a farm page asks for signing in, and remembers where to go", async ({ page }) => { await page.goto("/app/maps"); await expect(page).toHaveURL(/\/sign-in\?to=%2Fapp%2Fmaps$/); });
test("the demo opens with one press, stays open, and can be left", async ({ page }) => {
  await page.goto("/sign-in?to=/app/money"); await page.getByRole("button", { name: "Try the demo" }).click(); await expect(page).toHaveURL(/\/app\/money$/, { timeout: 20_000 });
  await page.goto("/app/today"); await expect(page).toHaveURL(/\/app\/today$/); await page.getByRole("button", { name: "Skip", exact: true }).click(); await expect(page.locator("dialog[open]")).toHaveCount(0); const me = page.getByLabel("Your account", { exact: true }); await me.click(); await expect(page.getByText("You are looking at a sample farm")).toBeVisible();
  await page.getByRole("button", { name: "Leave the demo" }).click(); await page.waitForURL((u) => u.pathname === "/"); await page.goto("/app/today"); await expect(page).toHaveURL(/\/sign-in/);
});
