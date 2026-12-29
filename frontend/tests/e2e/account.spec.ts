import AxeBuilder from "@axe-core/playwright";
import { expect, test } from "@playwright/test";

// Whether accounts are set up differs from copy to copy: these hold in both.
for (const [path, title] of [["/sign-in", /Sign in|New password/], ["/sign-up", /Create an account/], ["/forgot", /New password/]] as const) test(`${path} opens, reads well and fits`, async ({ page }) => {
  await page.goto(path); await expect(page).toHaveTitle(title); await expect(page.getByRole("heading", { level: 1 })).toBeVisible(); await page.waitForTimeout(1500);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true); expect((await new AxeBuilder({ page }).analyze()).violations.map((v) => v.id)).toEqual([]);
});
test("a forgotten password: a wrong code is said and can be typed again, a pasted one is taken", async ({ page }) => {
  // no letter is sent and no code is asked for: the answers are given here
  await page.route("**/api/auth/email-otp/request-password-reset", (r) => r.fulfill({ json: { success: true } }));
  await page.route("**/api/auth/email-otp/check-verification-otp", (r) => ((r.request().postDataJSON() as { otp: string }).otp === "428613" ? r.fulfill({ json: { success: true } }) : r.fulfill({ status: 400, json: { code: "INVALID_OTP", message: "" } })));
  await page.goto("/forgot"); const mail = page.getByLabel("Email"); test.skip(!(await mail.isVisible()), "no accounts or no mail here"); await mail.fill("farmer@example.com"); await page.getByRole("button", { name: "Send the code" }).click();
  const code = page.getByLabel("Six digit code"); await expect(code).toBeFocused(); await page.keyboard.type("428611"); await expect(page.getByText("That code is not right")).toBeVisible(); await expect(code).toHaveValue("");
  await page.keyboard.type("4"); await expect(page.getByText("That code is not right")).toHaveCount(0); await page.waitForTimeout(400); expect((await new AxeBuilder({ page }).analyze()).violations.map((v) => v.id)).toEqual([]);
  await code.fill("428 613"); await expect(page.getByLabel("New password")).toBeFocused();
});
test("the front page leads to signing in", async ({ page, isMobile }) => { await page.goto("/"); if (isMobile) await page.getByRole("button", { name: "Menu" }).click(); await page.getByRole("link", { name: "Sign in" }).first().click(); await expect(page).toHaveURL(/\/sign-in/); });
test("a farm page asks for signing in, and remembers where to go", async ({ page }) => { await page.goto("/app/maps"); await expect(page).toHaveURL(/\/sign-in\?to=%2Fapp%2Fmaps$/); });
test("the demo opens with one press, stays open, and can be left", async ({ page }) => {
  await page.goto("/sign-in?to=/app/money"); await page.getByRole("button", { name: "Try the demo" }).click(); await expect(page).toHaveURL(/\/app\/money$/, { timeout: 20_000 });
  await page.goto("/app/today"); await expect(page).toHaveURL(/\/app\/today$/); await page.getByRole("button", { name: "Skip", exact: true }).click(); await expect(page.locator("dialog[open]")).toHaveCount(0); const me = page.getByLabel("Your account", { exact: true }); await me.click(); await expect(page.getByText("You are looking at a sample farm")).toBeVisible();
  await page.getByRole("button", { name: "Leave the demo" }).click(); await page.waitForURL((u) => u.pathname === "/"); await page.goto("/app/today"); await expect(page).toHaveURL(/\/sign-in/);
});
