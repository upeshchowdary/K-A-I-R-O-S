// Product shots for the overview's "inside the demo" section, taken from the running demo (sample data only).
// Needs a production server: pnpm build && pnpm exec next start --port 3300, then from frontend/:
//   node scripts/capture-product.mjs [http://localhost:3300]
// Out: public/story/v2/product/{money,today-phone}-{w}.{avif,webp} and the row previews prev-{name}.webp
import { createRequire } from "node:module";
import { mkdir } from "node:fs/promises";
import { realpathSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const req = createRequire(join(ROOT, "package.json"));
const { chromium } = req("@playwright/test");
const sharp = createRequire(realpathSync(join(ROOT, "node_modules/next/package.json")))("sharp");
const BASE = process.argv[2] ?? "http://localhost:3300";
const OUT = join(ROOT, "public/story/v2/product");
await mkdir(OUT, { recursive: true });

const shots = [
  // the river: every amount is sample data, nothing live
  { name: "money", path: "/app/money", viewport: { width: 1440, height: 900 }, dpr: 2, widths: [1280, 2560] },
  // the first screen of Today on a phone
  { name: "today-phone", path: "/app/today", viewport: { width: 390, height: 844 }, dpr: 3, mobile: true, widths: [600, 1170] },
  // hover previews for the overview's season list (4:3, sample data only; the live map is not shown)
  ...[["farm", "/app/farm", ".fplan", 150], ["field", "/app/farm/fields/fld-canal"], ["scenarios", "/app/farm/scenarios"], ["documents", "/app/inputs/documents"],
    ["quotes", "/app/inputs/quotes"], ["market", "/app/markets/mkt-guntur"], ["river", "/app/money", ".mny-top", 150]]
    .map(([name, path, scrollTo, offset]) => ({ name: `prev-${name}`, path, scrollTo, offset, viewport: { width: 1200, height: 900 }, dpr: 1, widths: [640], webpOnly: true })),
];

const browser = await chromium.launch();
for (const s of shots) {
  const ctx = await browser.newContext({ viewport: s.viewport, deviceScaleFactor: s.dpr, ...(s.mobile ? { isMobile: true, hasTouch: true } : {}), reducedMotion: "no-preference" });
  const page = await ctx.newPage();
  await page.goto(BASE + s.path, { waitUntil: "load" });
  if (s.scrollTo) await page.evaluate(([sel, off]) => { const el = document.querySelector(sel); if (el) window.scrollTo(0, el.getBoundingClientRect().top + scrollY - off); }, [s.scrollTo, s.offset ?? 0]);
  await page.waitForTimeout(4000); // entrance animations and the river's draw-in
  const png = await page.screenshot({ type: "png" });
  for (const w of s.widths) {
    const img = sharp(png).resize({ width: w });
    if (s.webpOnly) { await img.clone().webp({ quality: 82 }).toFile(join(OUT, `${s.name}.webp`)); continue; }
    await img.clone().avif({ quality: 62, effort: 6 }).toFile(join(OUT, `${s.name}-${w}.avif`));
    await img.clone().webp({ quality: 84 }).toFile(join(OUT, `${s.name}-${w}.webp`));
  }
  console.log(s.name, "ok");
  await ctx.close();
}
await browser.close();
