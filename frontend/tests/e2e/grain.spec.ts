import { expect, test } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";

const at = (sel: string, p: number) => [sel, p] as const;

test.describe("the overview", () => {
  test("opens on the grain, then a tomato, then a chilli, with one price tag for all", async ({ page }) => {
    const errors: string[] = []; page.on("pageerror", (e) => errors.push(String(e)));
    await page.goto("/"); await expect(page.getByRole("heading", { level: 1 })).toHaveText(/What is one\s*grain of paddy\s*worth\?/);
    const go = async ([sel, p]: readonly [string, number]) => { await page.evaluate(([s, q]) => { const e = document.querySelector(s as string)!; const r = e.getBoundingClientRect(); window.scrollTo({ top: r.top + scrollY + (q as number) * (r.height - innerHeight), behavior: "instant" }); }, [sel, p] as const); };
    await go(at("#crops", 0.36)); await expect(page.locator("#tomato-h")).toBeVisible(); await expect(page.locator("#crops .g-tag")).toContainText("24 paise");
    await go(at("#crops", 0.86)); await expect(page.locator("#chilli-h")).toBeVisible(); await expect(page.locator("#crops .g-tag")).toContainText("red chilli");
    await go(at("#leaf", 0.98)); await expect(page.locator("#leaf")).toContainText("Likely blast", { timeout: 15_000 });
    expect(errors).toEqual([]);
  });

  test("tells the whole story without motion", async ({ browser }) => {
    const c = await browser.newContext({ reducedMotion: "reduce" }); const page = await c.newPage(); await page.goto("/");
    for (const id of ["#tomato-h", "#chilli-h", "#winnow-title", "#leaf-h", "#market-h", "#board-h", "#close-h"]) await expect(page.locator(id)).toBeVisible();
    const r = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21aa"]).analyze(); expect(r.violations.map((v) => v.id)).toEqual([]); await c.close();
  });

  test("the selling day answers to the keyboard", async ({ page }) => {
    await page.goto("/#market"); const day = page.getByRole("slider", { name: "Selling day" }); await day.focus(); const before = await day.getAttribute("aria-valuetext"); await expect(async () => { await day.focus(); await page.keyboard.press("ArrowRight"); await expect(day).not.toHaveAttribute("aria-valuetext", before!, { timeout: 700 }); }).toPass(); // while the page wakes up, focus can be dropped once
  });
});

test("leaving Features while its 3D model stands breaks nothing", async ({ page }) => {
  const bad: string[] = []; page.on("pageerror", (e) => bad.push(e.message));
  await page.goto("/features"); await expect(page.locator(".dt-label")).toHaveCount(4, { timeout: 30_000 });
  await page.evaluate(() => document.querySelector<HTMLAnchorElement>('header a[href="/about"]')!.click()); // a press from script: on a phone the link lies in the closed menu
  await expect(page).toHaveURL(/\/about$/); await page.waitForTimeout(800); expect(bad).toEqual([]);
});
