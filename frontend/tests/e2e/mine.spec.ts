import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";

/** Everybody sees their own things, on every device. Makes accounts, so it runs only against a copy on this computer that can keep them. */
const PASS = "blue canal gate"; let turn = 0;
const mail = (name: string) => `check-${name}-${Date.now()}-${turn++}@example.com`;
/** The guide for new people lies over the page; only the check about the guide itself wants it (`guide`). */
const enter = async (page: Page, path: "/sign-up" | "/sign-in", email: string, guide = false) => {
  if (!guide) await page.addInitScript(() => { if (localStorage.getItem("kairos-tour") === "new") localStorage.setItem("kairos-tour", "seen"); });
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
test("what two devices wrote while apart is joined, and both can sign out", async ({ page, context, browser }) => {
  const ravi = mail("both"); await enter(page, "/sign-up", ravi); await pay(page, "First urea", "1200"); await saved(page); const phone = await (await browser.newContext()).newPage(); await enter(phone, "/sign-in", ravi); expect(await book(phone)).toContain("First urea");
  await page.goto("/app/money/entries/new?kind=expense"); await page.waitForTimeout(2500); await context.setOffline(true); await page.getByLabel("How much did you pay?").fill("350"); await page.getByLabel("What exactly?").fill("Seed without a signal"); await page.getByRole("button", { name: "Check it" }).click(); await page.getByRole("button", { name: /save/i }).first().click();
  await pay(phone, "Oil from the phone", "900"); await saved(phone); await context.setOffline(false); await page.evaluate(() => dispatchEvent(new Event("online"))); await saved(page);
  for (const p of [page, phone]) { const seen = await book(p); for (const what of ["First urea", "Seed without a signal", "Oil from the phone"]) expect(seen).toContain(what); } await leave(page); await phone.context().close();
});
test("a full account can still be left, and nothing of it stays for the next person", async ({ page }) => {
  await enter(page, "/sign-up", mail("full")); await page.route("**/api/mine", (r) => (r.request().method() === "PUT" ? r.fulfill({ status: 413, json: { why: "full" } }) : r.continue())); await pay(page, "Too much", "500"); await page.goto("/app/more/data"); await expect(page.getByText("Not everything fits")).toBeVisible({ timeout: 30_000 });
  await leave(page); expect(await page.evaluate(() => JSON.stringify(localStorage))).not.toContain("Too much"); await page.goto("/app/today"); await expect(page).toHaveURL(/\/sign-in/);
});
test("the commonest passwords are refused in plain words", async ({ page }) => { await page.goto("/sign-up"); await page.getByLabel("Username").fill("x"); await page.getByLabel("Email").fill(mail("weak")); await page.getByLabel("New password", { exact: true }).fill("password"); await page.getByRole("button", { name: /Create account/ }).click(); await expect(page.getByText("one of the first anybody would try")).toBeVisible(); });
test("an account can be deleted with its password, and is gone everywhere", async ({ page }) => {
  const gone = mail("gone"); await enter(page, "/sign-up", gone); await pay(page, "Soon gone", "300"); await saved(page); await page.getByRole("button", { name: "Delete my account" }).click(); const yes = page.getByRole("button", { name: "Delete my account for good" });
  await yes.click(); await expect(page.getByText("Enter your password.")).toBeVisible(); await page.getByLabel("Your password").fill("not this one"); await yes.click(); await expect(page.getByText("Nothing was deleted")).toBeVisible();
  expect((await new AxeBuilder({ page }).include("dialog").analyze()).violations.map((v) => v.id)).toEqual([]);
  await page.getByLabel("Your password").fill(PASS); await yes.click(); await page.waitForURL((u) => u.pathname === "/", { timeout: 30_000 }); expect(await page.evaluate(() => JSON.stringify(localStorage))).not.toContain("Soon gone");
  await page.goto("/app/today"); await expect(page).toHaveURL(/\/sign-in/); await page.getByLabel("Email").fill(gone); await page.getByLabel("Password", { exact: true }).fill(PASS); await page.getByRole("button", { name: /^Sign in/ }).click(); await expect(page.getByText("do not match")).toBeVisible();
});
test("a new account is shown round once, and never again on any device", async ({ page, browser }) => {
  const nila = mail("nila"); await enter(page, "/sign-up", nila, true); const guide = page.locator("dialog[aria-labelledby=tour-name]"); await expect(guide).toBeVisible({ timeout: 30_000 });
  const count = Number((await guide.getByText(/^1 of \d$/).innerText()).at(-1)), names: string[] = [];
  for (let k = 1; k <= count; k++) { await expect(guide.getByText(`${k} of ${count}`)).toBeVisible(); names.push(await guide.getByRole("heading").innerText()); if (k === 1) expect((await new AxeBuilder({ page }).include("dialog").analyze()).violations.map((v) => v.id)).toEqual([]); await guide.getByRole("button", { name: k === count ? "Start" : "Next" }).click(); }
  expect(names.filter((n) => n !== "Call")).toEqual(["Today", "My farm", "Eye", "Ask"]); await expect(guide).toHaveCount(0); await saved(page); await page.goto("/app/today"); await page.waitForTimeout(6000); await expect(guide).toHaveCount(0);
  const phone = await (await browser.newContext()).newPage(); await enter(phone, "/sign-in", nila, true); await phone.waitForTimeout(6000); await expect(phone.locator("dialog[open]")).toHaveCount(0); await phone.context().close();
});
