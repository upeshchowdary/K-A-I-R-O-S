import { expect, test, type Page } from "@playwright/test";

// the small browser without a window knows no throw: the page would stay where the finger left it
test.use({ channel: "chromium" });

test.describe("under a finger", () => {
  test.skip(({ isMobile }) => !isMobile, "phones only");
  const throwPage = async (page: Page, dist: number, ms: number) => {
    const c = await page.context().newCDPSession(page), t0 = Date.now() / 1000, all: Promise<unknown>[] = [];
    const send = (type: "touchStart" | "touchMove" | "touchEnd", y: number, t: number) => all.push(c.send("Input.dispatchTouchEvent", { type, timestamp: t0 + t / 1000, touchPoints: type === "touchEnd" ? [] : [{ x: 200, y, id: 1 }] }));
    const from = dist > 0 ? 640 : 240; send("touchStart", from, 0); for (let t = 8; t <= ms; t += 8) { await page.waitForTimeout(6); send("touchMove", Math.round(from - (dist * t) / ms), t); } send("touchEnd", 0, ms + 4); await Promise.all(all);
  };
  /** Where the page stands once it is on a stop. A page that is still starting up may stand for a second on the way: it is given time, and must arrive by itself. */
  const rest = async (page: Page, moved: (y: number) => boolean) => {
    await expect.poll(() => page.evaluate(() => [Math.round(Math.min(...[...document.querySelectorAll(".g-stop")].map((e) => Math.abs(e.getBoundingClientRect().top)))), Math.round(scrollY)] as const).then(([off, y]) => (moved(y) ? off : 999)), { timeout: 9000 }).toBeLessThan(2);
    return page.evaluate(() => scrollY);
  };

  test("the page comes to rest on a finished picture, thrown or pulled slowly, and never springs back", async ({ page }) => {
    await page.goto("/"); await expect(page.locator("html")).toHaveAttribute("data-snap", ""); let y = 0;
    for (const [dist, ms] of [[300, 120], [300, 700], [220, 120], [300, 700]] as const) { await throwPage(page, dist, ms); const was = y; y = await rest(page, (at) => at > was + 9); }
    await throwPage(page, -300, 700); await rest(page, (at) => at < y - 9);
  });

  test("scenes and stops measure the same screen", async ({ page }) => {
    await page.goto("/"); const wrong = await page.evaluate(() => [...document.querySelectorAll<HTMLElement>("main > section")].filter((e) => e.querySelector(":scope > .g-stop")).flatMap((e) => { const pin = e.querySelector<HTMLElement>(":scope > .g-pin")!.offsetHeight, top = e.getBoundingClientRect().top; return e.dataset.rest!.split(" ").map((p, i) => Math.abs(e.querySelectorAll(":scope > .g-stop")[i]!.getBoundingClientRect().top - top - Number(p) * (e.offsetHeight - pin))); }).filter((d) => d > 1.5)); expect(wrong).toEqual([]);
  });
});
