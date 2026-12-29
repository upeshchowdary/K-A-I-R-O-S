import { expect, test, type Page } from "./signed-in";

/** Everything a farmer can open, and the field they mark on the map followed through the site. Also against the live site:
 *  PLAYWRIGHT_BASE_URL=https://kairos-farm.vercel.app pnpm exec playwright test site --workers=1 */
const WHERE = { latitude: 16.598, longitude: 80.861, accuracy: 15 };

/** What goes wrong on a page without anybody noticing: script errors, and our own routes that fail. */
function listen(page: Page) {
  const bad: string[] = [];
  page.on("pageerror", (e) => bad.push(`${new URL(page.url()).pathname}: ${e.message}`));
  page.on("response", (r) => { const u = new URL(r.url()); if (r.status() >= 400 && u.host === new URL(page.url()).host) bad.push(`${new URL(page.url()).pathname}: ${r.status()} ${u.pathname}`); });
  return bad;
}
/** Follows every link inside the site. Of pages that differ only by their id, three are opened. */
async function walk(page: Page, start: string[], only = /./) {
  const found: string[] = [], queue = [...start], seen = new Set(start), kinds = new Map<string, number>();
  while (queue.length) {
    const path = queue.shift()!;
    const res = await page.goto(path, { waitUntil: "domcontentloaded" });
    await page.waitForTimeout(1800);
    // a busy computer may need longer to fill the page; one that stays empty is still reported
    await page.waitForFunction(() => (document.querySelector("main")?.innerText ?? "").trim().length >= 40, null, { timeout: 8_000 }).catch(() => {});
    if ((res?.status() ?? 0) >= 400) found.push(`${path}: answered ${res?.status()}`);
    const is = await page.evaluate(() => ({ wide: document.documentElement.scrollWidth - innerWidth, text: document.querySelector("main")?.innerText ?? document.body.innerText, links: [...document.querySelectorAll<HTMLAnchorElement>("a[href^='/']")].map((a) => a.getAttribute("href")!.split(/[?#]/)[0]!) }));
    if (is.wide > 1) found.push(`${path}: ${is.wide}px wider than the screen`);
    if (is.text.trim().length < 40) found.push(`${path}: almost empty`);
    const odd = is.text.match(/\b(undefined|NaN|\[object Object\]|Invalid Date|Application error|Something went wrong)\b|\{[a-z]+\}/i);
    if (odd) found.push(`${path}: says "${odd[0]}"`);
    for (const l of is.links) {
      const kind = l.replace(/^(\/app\/(?:farm\/(?:fields|seasons|scenarios)|inputs\/groups|knowledge|markets|schemes|actions))\/(?!new$|harvest$|supply$)[^/]+$/, "$1/*");
      if (seen.has(l) || !only.test(l) || /\.\w+$/.test(l) || (kind !== l && (kinds.get(kind) ?? 0) >= 3)) continue;
      seen.add(l); kinds.set(kind, (kinds.get(kind) ?? 0) + 1); queue.push(l);
    }
  }
  console.log(`${seen.size} pages: ${[...seen].join(" ")}`);
  return found;
}
const START = ["/", "/app/today", "/app/farm", "/app/farm/fields", "/app/farm/tasks", "/app/farm/weather", "/app/farm/grow", "/app/farm/scenarios", "/app/farm/scenarios/new", "/app/maps", "/app/markets", "/app/markets/harvest", "/app/markets/supply", "/app/money", "/app/money/ledger", "/app/money/cashflow", "/app/money/attribution", "/app/money/outcomes", "/app/money/entries/new", "/app/inputs", "/app/inputs/check", "/app/inputs/quotes", "/app/inputs/groups", "/app/inputs/documents", "/app/eye", "/app/actions", "/app/schemes", "/app/knowledge", "/app/ask", "/app/system", "/app/more/settings"];

/** Marks a field by tapping four corners on the map, the way a farmer does. */
export async function markField(page: Page, name: string) {
  await page.goto("/app/maps");
  await expect(page.getByText(/Your location/)).toBeVisible({ timeout: 40_000 });
  await page.waitForTimeout(4000);
  await page.getByRole("button", { name: "Mark my field" }).click();
  const box = (await page.locator("canvas.maplibregl-canvas").first().boundingBox())!;
  const phone = page.viewportSize()!.width < 700, x = box.x + box.width * 0.5, y = box.y + box.height * (phone ? 0.3 : 0.42), d = phone ? 60 : 110;
  for (const [a, b] of [[-d, -d], [d, -d], [d, d], [-d, d]] as const) { await page.mouse.click(x + a, y + b * 0.7); await page.waitForTimeout(500); }
  await expect(page.getByRole("region", { name: "Mark my field" }).getByRole("heading")).toContainText(/acre|cent/);
  await page.getByRole("textbox", { name: /name/i }).fill(name);
  await page.getByRole("button", { name: /save/i }).click();
}

test("every page opens, fits the screen and says nothing broken", async ({ page }) => {
  test.setTimeout(900_000);
  const bad = listen(page), found = await walk(page, START);
  expect([...found, ...new Set(bad)]).toEqual([]);
});

test.describe("a marked field", () => {
  test.use({ permissions: ["geolocation"], geolocation: WHERE });
  test("stands on Maps, Today, My farm and its own page", async ({ page }, info) => {
    test.setTimeout(400_000);
    const bad = listen(page), shot = (n: string) => page.screenshot({ path: info.outputPath(`${n}.jpg`), type: "jpeg", quality: 60, fullPage: n !== "maps" });
    await markField(page, "River field");
    await page.waitForTimeout(5000); await shot("maps");
    for (const [n, path] of [["today", "/app/today"], ["farm", "/app/farm"], ["fields", "/app/farm/fields"]] as const) {
      await page.goto(path);
      await expect(page.locator("main").getByText(/River field/i).first()).toBeVisible({ timeout: 20_000 });
      if (n !== "today") await expect(page.locator("main").getByText("North field")).toHaveCount(0);
      await page.waitForTimeout(12_000); await shot(n);
    }
    const id = await page.evaluate(() => (JSON.parse(localStorage.getItem("kairos.my-land")!) as { id: string }[])[0]!.id);
    await page.goto(`/app/farm/fields/${id}?tell=1`); await page.waitForTimeout(9000); await shot("field");
    expect([...new Set(bad)]).toEqual([]);
  });
});

test.describe("a farmer's day", () => {
  test.use({ permissions: ["geolocation"], geolocation: WHERE });
  /** A field that is already marked, to begin a test in the middle. */
  const withField = async (page: Page) => {
    await page.goto("/app/today");
    await page.evaluate((v) => localStorage.setItem("kairos.my-land", v), JSON.stringify([{ id: "land-t", name: "River field", ring: [[80.86, 16.598], [80.862, 16.598], [80.862, 16.5998], [80.86, 16.5998]], acres: 10.5, made: "2026-12-01T00:00:00Z" }]));
  };
  const daysAgo = (n: number) => new Date(Date.now() - n * 864e5).toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" });

  test("says what grows, and My farm knows when to cut it", async ({ page }) => {
    await withField(page);
    await page.goto("/app/farm/fields/land-t?tell=1");
    const box = page.getByRole("dialog", { name: "Change this field" });
    await box.getByRole("textbox", { name: /Variety/ }).fill("MTU 1010");
    await box.getByRole("textbox", { name: /Planted on/ }).fill(daysAgo(30));
    await box.getByText("Borewell").click();
    await box.getByRole("button", { name: "Save field" }).click();
    await expect(box).toBeHidden({ timeout: 20_000 }); // 0.3 s with a graphics card; without one, drawing can stall for seconds
    await expect(page.locator("main").getByText(/MTU 1010/).first()).toBeVisible();
    await expect(page.locator("main").getByText(/Borewell/i).first()).toBeVisible();
    await page.goto("/app/farm");
    await expect(page.locator("main").getByText(/Cut the river field from/i).first()).toBeVisible();
    await expect(page.locator("main").getByText(/What grows/)).toHaveCount(0);
  });

  test("the farm's pages hold together with only a marked field", async ({ page }) => {
    test.setTimeout(400_000);
    await withField(page);
    const bad = listen(page), found = await walk(page, ["/app/today", "/app/farm", "/app/farm/fields/land-t", "/app/farm/tasks", "/app/farm/weather", "/app/farm/grow", "/app/farm/grow?field=land-t", "/app/farm/scenarios/new?field=land-t", "/app/maps?selected=land-t", "/app/more/settings"], /^\/app\/farm/);
    expect([...found, ...new Set(bad)]).toEqual([]);
  });

  test("on their own farm, no worry of the sample farm shows, not for a moment", async ({ page }) => {
    await withField(page);
    await page.goto("/app/today");
    await expect(page.locator("main").getByText("River field").first()).toBeVisible();
    await page.addInitScript(() => { const seen: string[] = []; (window as unknown as { seen: string[] }).seen = seen; const look = () => { const m = document.querySelector("main"); if (m && getComputedStyle(m).visibility !== "hidden" && /Insecticide A|Loan of/.test(m.innerText)) seen.push(location.pathname); requestAnimationFrame(look); }; look(); });
    for (const path of ["/app/today", "/app/inputs"]) {
      await page.goto(path); await page.waitForTimeout(3000);
      expect(await page.evaluate(() => (window as unknown as { seen: string[] }).seen)).toEqual([]);
    }
  });

  test("writes a cost, finds it in the book, and takes it back", async ({ page }) => {
    await page.goto("/app/money/entries/new");
    await page.getByRole("button", { name: "Check it" }).click();
    await expect(page.getByRole("heading", { name: "What did you pay for?" })).toBeVisible(); // nothing without an amount
    await page.getByRole("textbox", { name: "How much did you pay?" }).fill("1234");
    await page.getByText("Labour", { exact: true }).first().click();
    await page.getByRole("textbox", { name: /What exactly/ }).fill("Weeding by test");
    await page.getByRole("button", { name: "Check it" }).click();
    await page.getByRole("button", { name: /^(Save|Yes, save|Save it)/ }).click();
    await page.waitForTimeout(1500);
    await expect(page.locator("main").getByText(/1,234 is written down/)).toBeVisible();
    await page.goto("/app/money/ledger");
    const line = page.locator("main").getByRole("button", { name: /Weeding by test/ }).filter({ visible: true }).first();
    await expect(line).toBeVisible();
    await expect(page.locator("main").getByText(/1,234/).filter({ visible: true }).first()).toBeVisible();
    await line.click();
    await page.getByRole("button", { name: "Correct a mistake" }).click();
    await page.getByRole("button", { name: "Only take it back" }).click();
    await page.goto("/app/money/ledger");
    await expect(page.locator("main").getByText(/taken back/i).filter({ visible: true }).first()).toBeVisible();
  });

  test("a purchase is judged, and never without a price", async ({ page }) => {
    await page.goto("/app/inputs/check");
    await page.getByRole("button", { name: /GreenMax Super/ }).click();
    const price = page.getByRole("textbox", { name: /Price for all the packs/ });
    await page.getByRole("textbox", { name: "Weight printed on one pack" }).fill("1000");
    await price.fill(""); await page.getByRole("button", { name: "Check it" }).click();
    await expect(price).toBeVisible(); // no answer without a price
    await expect(page.getByText("Passes all four checks")).toHaveCount(0);
    await price.fill("450"); await page.getByRole("button", { name: "Check it" }).click();
    await expect(page.locator("main").getByText("We do not know this product").first()).toBeVisible();
  });

  test("the search opens pages and closes", async ({ page }) => {
    await page.goto("/app/today"); await page.waitForTimeout(1500);
    await page.keyboard.press("Control+k");
    const box = page.getByRole("dialog", { name: "Search" });
    await box.getByRole("combobox").fill("schem"); await page.keyboard.press("Enter");
    await expect(page).toHaveURL(/\/app\/schemes/);
    await page.getByRole("button", { name: "Search KAIROS" }).click();
    await box.getByRole("combobox").fill("zzzz"); await expect(box.getByRole("status")).toContainText("zzzz");
    await box.getByRole("button", { name: "Close search" }).click(); await expect(box).toBeHidden();
  });

  test("today's prices, the outlook and the weather are really there", async ({ page }) => {
    await page.goto("/app/markets");
    await expect(page.locator("main").getByText(/₹\s?[\d,]{3,}/).first()).toBeVisible({ timeout: 60_000 });
    await page.goto("/app/farm/weather");
    await expect(page.locator("main").getByText(/\d{1,2}°/).first()).toBeVisible({ timeout: 30_000 });
  });

  test("a field is removed on the map and brought back", async ({ page }) => {
    test.setTimeout(120_000);
    await withField(page);
    await page.goto("/app/maps?selected=land-t");
    const card = page.getByRole("region", { name: "River field" });
    await expect(card).toBeVisible({ timeout: 40_000 });
    await card.getByRole("button", { name: "Remove" }).click();
    expect(await page.evaluate(() => JSON.parse(localStorage.getItem("kairos.my-land")!).length)).toBe(0);
    await page.getByRole("button", { name: /undo|bring/i }).first().click();
    await expect.poll(() => page.evaluate(() => JSON.parse(localStorage.getItem("kairos.my-land")!).length)).toBe(1);
  });
});

test.describe("a browser that says it is on the Arctic sea", () => {
  test.use({ permissions: ["geolocation"], geolocation: { latitude: 72.88, longitude: 19.08, accuracy: 20 } });
  test("the map stays on Andhra Pradesh and says why", async ({ page }) => {
    const refused: string[] = [];
    page.on("requestfailed", (r) => { if (r.url().includes("World_Imagery") && r.failure()?.errorText !== "net::ERR_ABORTED") refused.push(r.url()); });
    await page.goto("/app/maps");
    await expect(page.getByText(/outside India/).first()).toBeVisible({ timeout: 40_000 });
    await expect(page.getByText(/Your location · accuracy/)).toHaveCount(0);
    await page.waitForTimeout(4000);
    expect(refused).toEqual([]);
    await page.getByRole("combobox", { name: /Search villages/ }).click();
    await expect(page.getByRole("option").nth(1)).toContainText(/district/); // the nearest districts, not the nearest to Norway
  });
});
