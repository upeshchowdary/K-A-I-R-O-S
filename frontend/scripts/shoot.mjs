// Usage: node scripts/shoot.mjs <outDir> <width>x<height>[,<w>x<h>...] <url> [<url>...]
// Saves full-res PNGs (to disk, for evidence) — review via downscaled contact sheets (scripts/sheet.py).
import { chromium } from "@playwright/test";
import fs from "node:fs";
import path from "node:path";
const [out, sizes, ...urls] = process.argv.slice(2);
fs.mkdirSync(out, { recursive: true });
const browser = await chromium.launch();
const errors = [];
for (const size of sizes.split(",")) {
  const [width, height] = size.split("x").map(Number);
  const ctx = await browser.newContext({ viewport: { width, height }, deviceScaleFactor: 1, reducedMotion: process.env.REDUCED ? "reduce" : "no-preference" });
  const page = await ctx.newPage();
  page.on("console", (m) => m.type() === "error" && errors.push(`${size} ${m.text()}`));
  page.on("pageerror", (e) => errors.push(`${size} pageerror ${e.message}`));
  for (const url of urls) {
    await page.goto(url, { waitUntil: "networkidle" });
    await page.waitForTimeout(Number(process.env.WAIT ?? 400));
    const name = url.replace(/^https?:\/\/[^/]+|^file:\/\/.*\//g, "").replace(/[^a-z0-9]+/gi, "_").replace(/^_|_$/g, "") || "root";
    await page.screenshot({ path: path.join(out, `${name}__${size}.png`), fullPage: !process.env.VIEWPORT_ONLY });
  }
  await ctx.close();
}
await browser.close();
console.log(`shots=${urls.length * sizes.split(",").length} errors=${errors.length}`);
if (errors.length) console.log(errors.slice(0, 15).join("\n"));
