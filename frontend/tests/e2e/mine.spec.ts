import { expect, test, type Page } from "@playwright/test";

/** Everybody sees their own things, on every device. Makes accounts, so it runs only against a copy on this computer that can keep them. */
const PASS = "blue canal gate"; let turn = 0;
const mail = (name: string) => `check-${name}-${Date.now()}-${turn++}@example.com`;
const enter = async (page: Page, path: "/sign-up" | "/sign-in", email: string) => {
  await page.goto(path); if (path === "/sign-up") await page.getByLabel("Username").fill(email.split("-")[1]!); await page.getByLabel("Email").fill(email); await page.getByLabel(path === "/sign-up" ? "New password" : "Password", { exact: true }).fill(PASS);
  await page.getByRole("button", { name: path === "/sign-up" ? /Create account/ : /^Sign in/ }).click(); await page.waitForURL(/\/app\/today/, { timeout: 60_000 });
};
const saved = async (page: Page) => { await page.goto("/app/more/data"); await expect(page.getByText("All saved")).toBeVisible({ timeout: 30_000 }); await page.waitForTimeout(3500); await expect(page.getByText("All saved")).toBeVisible(); };
const leave = async (page: Page) => { await page.getByLabel("Your account", { exact: true }).click(); await page.getByRole("button", { name: "Sign out" }).click(); await page.waitForURL((u) => u.pathname === "/", { timeout: 30_000 }); };
const pay = async (page: Page, what: string, rupees: string) => { await page.goto("/app/money/entries/new?kind=expense"); await page.getByLabel("How much did you pay?").fill(rupees); await page.getByLabel("What exactly?").fill(what); await page.getByRole("button", { name: "Check it" }).click(); await page.getByRole("button", { name: /save/i }).first().click(); await page.waitForTimeout(800); };
const book = async (page: Page) => { await page.goto("/app/money/ledger"); await page.waitForTimeout(2500); return page.locator("main").innerText(); };

test.beforeEach(async ({ page, baseURL }, info) => { test.skip(!/localhost|127\.0\.0\.1/.test(baseURL ?? "") || info.project.name !== "desktop", "accounts are made only on this computer, once"); await page.goto("/sign-up"); test.skip(!(await page.getByLabel("Username").isVisible()), "this copy keeps no accounts"); test.setTimeout(240_000); });

test("two people on one computer never see each other's money, and one person sees theirs on a second device", async ({ page, browser }) => {
  const ravi = mail("ravi"), sita = mail("sita"); await enter(page, "/sign-up", ravi); await pay(page, "Urea of Ravi", "1200"); await saved(page); await leave(page);
  expect(await page.evaluate(() => Object.keys(localStorage).filter((k) => /^kairos[-.](demo|trade|supply|my-land)/.test(k)))).toEqual([]); // nothing of Ravi stays behind
  await enter(page, "/sign-up", sita); expect(await book(page)).not.toContain("Urea of Ravi"); await pay(page, "Seed of Sita", "800"); await saved(page);
  const phone = await (await browser.newContext()).newPage(); await enter(phone, "/sign-in", ravi); const seen = await book(phone); expect(seen).toContain("Urea of Ravi"); expect(seen).not.toContain("Seed of Sita"); await phone.context().close();
});
test("a new farmer's pages hold nothing of the sample farm", async ({ page }) => {
  await enter(page, "/sign-up", mail("new")); const found: string[] = [];
  for (const p of ["/app/today", "/app/farm", "/app/money", "/app/money/cashflow", "/app/money/ledger", "/app/money/outcomes", "/app/markets/harvest", "/app/inputs", "/app/inputs/quotes", "/app/inputs/documents", "/app/inputs/check", "/app/inputs/groups", "/app/actions", "/app/more/notifications", "/app/more/data"]) {
    await page.goto(p); await page.waitForTimeout(2200); const t = await page.locator("main").innerText(); const odd = t.match(/18,500|Insecticide A|Agri store|Kothapalli|north field|canal-side field|sample farm|GreenMax|on this phone|NaN|undefined|Infinity/i); if (odd) found.push(`${p}: ${odd[0]}`);
  }
  expect(found).toEqual([]);
});
test("opened without an answer from the site, what is written is still saved once it answers", async ({ page }) => {
  await enter(page, "/sign-up", mail("away")); let down = true; await page.route("**/api/auth/get-session", (r) => (down ? r.abort() : r.continue())); await page.goto("/app/more/data"); await expect(page.getByText("Waiting for the signal")).toBeVisible({ timeout: 30_000 });
  down = false; await page.evaluate(() => dispatchEvent(new Event("online"))); await expect(page.getByText("All saved")).toBeVisible({ timeout: 30_000 }); await expect(page.getByLabel("Your account", { exact: true })).toBeVisible();
});
test("a full account can still be left, and nothing of it stays for the next person", async ({ page }) => {
  await enter(page, "/sign-up", mail("full")); await page.route("**/api/mine", (r) => (r.request().method() === "PUT" ? r.fulfill({ status: 413, json: { why: "full" } }) : r.continue())); await pay(page, "Too much", "500"); await page.goto("/app/more/data"); await expect(page.getByText("Not everything fits")).toBeVisible({ timeout: 30_000 });
  await leave(page); expect(await page.evaluate(() => JSON.stringify(localStorage))).not.toContain("Too much"); await page.goto("/app/today"); await expect(page).toHaveURL(/\/sign-in/);
});
test("the commonest passwords are refused in plain words", async ({ page }) => { await page.goto("/sign-up"); await page.getByLabel("Username").fill("x"); await page.getByLabel("Email").fill(mail("weak")); await page.getByLabel("New password", { exact: true }).fill("password"); await page.getByRole("button", { name: /Create account/ }).click(); await expect(page.getByText("one of the first anybody would try")).toBeVisible(); });
