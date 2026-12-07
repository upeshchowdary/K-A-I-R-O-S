// Story capture: viewport shots per chapter at local progress 0/50/100%, plus diagnostics.
// node scripts/story-shoot.mjs <outDir> <WxH> [query] [--chapters ch1,ch3] [--progress 0,0.5,1]
import { chromium } from "@playwright/test";
import fs from "node:fs";
const [out, size, query = ""] = process.argv.slice(2);
const arg = (k, d) => { const i = process.argv.indexOf(k); return i > 0 ? process.argv[i + 1] : d; };
const chapters = arg("--chapters", "ch1,ch2,ch3,ch4,ch5,ch6,ch7,ch8,ch9").split(",");
const prog = arg("--progress", "0,0.5,1").split(",").map(Number);
const [width, height] = size.split("x").map(Number);
fs.mkdirSync(out, { recursive: true });
const browser = await chromium.launch({ args: ["--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--ignore-gpu-blocklist"] });
const ctx = await browser.newContext({ viewport: { width, height }, reducedMotion: process.env.REDUCED ? "reduce" : "no-preference" });
const page = await ctx.newPage();
const errs = [], ext = new Set();
page.on("pageerror", (e) => errs.push(e.message)); page.on("console", (m) => m.type() === "error" && errs.push(m.text()));
page.on("request", (r) => { const u = new URL(r.url()); if (!["127.0.0.1", "localhost"].includes(u.hostname) && /^https?:/.test(u.protocol)) ext.add(r.url()); });
await page.goto(`http://127.0.0.1:3100/${query}`, { waitUntil: "networkidle" });
await page.waitForTimeout(2500);
const diag = await page.evaluate(() => ({ tier: document.querySelector(".story")?.dataset.tier, world: !!document.querySelector(".story")?.dataset.world, canvas: !!document.querySelector(".story-world canvas"), docH: document.documentElement.scrollHeight }));
console.log("diag", JSON.stringify(diag));
for (const ch of chapters) {
  for (const p of prog) {
    await page.evaluate(([id, p]) => {
      const el = document.getElementById(id); const top = el.getBoundingClientRect().top + scrollY;
      const travel = Math.max(0, el.offsetHeight - innerHeight);
      const y = top - (p === 0 ? innerHeight * 0.0 : 0) + travel * p;
      window.scrollTo({ top: y, behavior: "instant" });
    }, [ch, p]);
    await page.waitForTimeout(1200);
    await page.screenshot({ path: `${out}/${ch}_${Math.round(p * 100)}__${size}.png` });
  }
}
const fps = await page.evaluate(() => (window).__kairosFps ?? []);
console.log("fps samples", JSON.stringify(fps.slice(-12)));
console.log("errors", errs.length, errs.slice(0, 5)); console.log("external", [...ext]);
await browser.close();
