/**
 * Looks at a page the way a person does: computer and phone, screen by screen.
 *   node scripts/turn.mjs node scripts/look.mjs app/farm OUT_DIR [--desk|--phone] [--name farm] [--do steps.mjs]
 * Give the address without a leading slash (Git Bash rewrites it). `steps.mjs` may export `async (page, shot, phone) => {}` to use the page before the pictures.
 * Prints sideways overflow, errors in the console and buttons too small for a thumb.
 */
import { signedIn } from "./signed-in.mjs";
import { chromium, devices } from "@playwright/test"; import { mkdirSync } from "node:fs"; import { resolve } from "node:path"; import { pathToFileURL } from "node:url";
const a = process.argv.slice(2), opt = (n) => (a.includes(n) ? a[a.indexOf(n) + 1] : null), [path, out] = a; const name = opt("--name") ?? path.replace(/^app\//, "").replace(/\W+/g, "-");
mkdirSync(out, { recursive: true }); const steps = opt("--do") ? (await import(pathToFileURL(resolve(opt("--do"))).href)).default : null;
const b = signedIn(await chromium.launch({ headless: true, args: ["--enable-gpu", "--use-angle=d3d11"] }));
for (const phone of a.includes("--desk") ? [false] : a.includes("--phone") ? [true] : [false, true]) {
  const c = await b.newContext(phone ? { ...devices["Pixel 7"], viewport: { width: 390, height: 844 }, deviceScaleFactor: 1.5 } : { viewport: { width: 1440, height: 900 } }); const p = await c.newPage(); const errs = [];
  p.on("console", (m) => m.type() === "error" && errs.push(m.text().slice(0, 300))); p.on("pageerror", (e) => errs.push("PAGE " + String(e).slice(0, 300)));
  await p.goto(`http://localhost:3500/${path}`, { timeout: 120000 }); await p.waitForTimeout(3500); const tag = `${name}-${phone ? "p" : "d"}`; let n = 0; const shot = async (label) => { n += 1; await p.screenshot({ path: `${out}/${tag}${label ? `-${label}` : n}.jpg`, type: "jpeg", quality: 86 }); };
  if (steps) await steps(p, shot, phone); else { await shot(); const step = phone ? 680 : 780; const H = await p.evaluate(() => document.body.scrollHeight); for (let y = step; y < H - 200 && n < 9; y += step) { await p.evaluate((v) => scrollTo(0, v), y); await p.waitForTimeout(700); await shot(); } }
  const small = phone ? await p.evaluate(() => [...document.querySelectorAll("main button, main a, main input, main select")].filter((e) => { const r = e.getBoundingClientRect(); return r.width > 0 && r.height > 0 && r.height < 40 && !e.closest("p, dd, small"); }).slice(0, 8).map((e) => `${e.tagName} ${(e.textContent || e.getAttribute("aria-label") || "").trim().slice(0, 24)} ${Math.round(e.getBoundingClientRect().height)}px`)) : [];
  console.log(`${phone ? "phone" : "computer"}: ${n} pictures, overflow ${await p.evaluate(() => document.documentElement.scrollWidth - innerWidth)}, ${errs.length ? "ERRORS " + errs.slice(0, 5).join(" | ") : "no errors"}${small.length ? ", small targets: " + small.join("; ") : ""}`); await c.close();
}
await b.close();
