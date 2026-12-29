// node scripts/grain-shot.mjs OUT.jpg PATH [--w 1440] [--h 900] [--sel "#delta"] [--p 0,.25,.5,.75,1] [--phone] [--still] [--fps] [--wait 1500] [--crop x,y,w,h] [--move x,y]
// One browser at a time across all agents (lock file). Shots at progress points of a section, tiled into one sheet.
import { signedIn } from "./signed-in.mjs";
import { chromium, devices } from "@playwright/test"; import fs from "node:fs"; import path from "node:path"; import os from "node:os"; import { execFileSync } from "node:child_process";
const [out, rawUrl, ...rest] = process.argv.slice(2); const url = rawUrl.replace(/^[A-Za-z]:\/.*?Git(?=\/|$)\/?/, "/"); // Git Bash turns "/x" into "D:/Git/x"
 const o = {}; for (let i = 0; i < rest.length; i++) if (rest[i].startsWith("--")) o[rest[i].slice(2)] = rest[i + 1] && !rest[i + 1].startsWith("--") ? rest[++i] : true;
const lock = path.join(os.tmpdir(), "grain-shot.lock"); const alive = (p) => { try { process.kill(p, 0); return true; } catch { return false; } };
for (;;) { try { fs.writeFileSync(lock, String(process.pid), { flag: "wx" }); break; } catch { const p = +fs.readFileSync(lock, "utf8") || 0; if (!alive(p)) { try { fs.unlinkSync(lock); } catch {} continue; } await new Promise((r) => setTimeout(r, 1500)); } }
const done = () => { try { if (+fs.readFileSync(lock, "utf8") === process.pid) fs.unlinkSync(lock); } catch {} }; process.on("exit", done); process.on("SIGINT", () => process.exit(1));
const b = signedIn(await chromium.launch({ headless: true, channel: undefined, args: ["--use-angle=d3d11", "--enable-gpu", "--ignore-gpu-blocklist"] }));
try {
  const ctx = await b.newContext({ ...(o.phone ? devices["Pixel 7"] : { viewport: { width: +(o.w || 1440), height: +(o.h || 900) }, deviceScaleFactor: 1 }), reducedMotion: o.still ? "reduce" : "no-preference" });
  if (o.at) await ctx.addCookies([{ name: "kairos-at", value: o.at, url: "http://localhost:" + (process.env.PORT || 3500) }]); const page = await ctx.newPage(); const errs = []; page.on("console", (m) => m.type() === "error" && errs.push(m.text().slice(0, 300))); page.on("pageerror", (e) => errs.push("PAGE " + String(e).slice(0, 300)));
  await page.goto(`http://localhost:${process.env.PORT || 3500}${url.startsWith("/") ? url : "/" + url}`, { waitUntil: "load", timeout: 120000 }); await page.waitForTimeout(+(o.wait || 1500));
  const ps = String(o.p ?? "0").split(",").map(Number); const files = [];
  for (const [i, p] of ps.entries()) {
    const y = await page.evaluate(([sel, p]) => { const e = sel ? document.querySelector(sel) : document.documentElement; const r = e.getBoundingClientRect(); const top = r.top + scrollY; return top + p * Math.max(0, r.height - innerHeight); }, [o.sel || null, p]);
    const from = await page.evaluate(() => scrollY); const steps = o.phone ? 6 : 12; for (let k = 1; k <= steps; k++) { await page.evaluate((y) => window.scrollTo({ top: y, behavior: "instant" }), from + ((y - from) * k) / steps); await page.waitForTimeout(45); } await page.waitForTimeout(+(o.settle || 700));
    if (o.move) { const [x, yy] = o.move.split(",").map(Number); await page.mouse.move(x, yy, { steps: 8 }); await page.waitForTimeout(500); }
    const f = path.join(os.tmpdir(), `grain-${process.pid}-${i}.png`); await page.screenshot({ path: f, ...(o.crop ? { clip: (([x, y, width, height]) => ({ x, y, width, height }))(o.crop.split(",").map(Number)) } : {}) }); files.push(f);
  }
  if (o.fps) { const r = await page.evaluate(async (sel) => { const e = sel ? document.querySelector(sel) : document.documentElement; const top = e.getBoundingClientRect().top + scrollY, h = Math.max(0, e.getBoundingClientRect().height - innerHeight); const d = []; let last = performance.now(); const t0 = last; await new Promise((res) => { const f = (t) => { d.push(t - last); last = t; const k = (t - t0) / 6000; window.scrollTo({ top: top + h * Math.min(1, k), behavior: "instant" }); k < 1 ? requestAnimationFrame(f) : res(); }; requestAnimationFrame(f); }); d.sort((a, b) => a - b); return { frames: d.length, median: +d[d.length >> 1].toFixed(1), p95: +d[Math.floor(d.length * .95)].toFixed(1), worst: +d.at(-1).toFixed(1) }; }, o.sel || null); console.log("frame ms", JSON.stringify(r)); }
  const cols = o.phone ? Math.min(6, files.length) : files.length > 1 ? 2 : 1; const rows = Math.ceil(files.length / cols); const args = ["-v", "error", "-y"]; files.forEach((f) => args.push("-i", f)); const tw = o.phone ? 412 : files.length > 1 ? 960 : +(o.w || 1440);
  const sc = files.map((_, i) => `[${i}]scale=${tw}:-2[s${i}]`).join(";"); const lay = files.map((_, i) => { const c = i % cols, r = Math.floor(i / cols); return `${c ? Array(c).fill("w0").join("+") : 0}_${r ? Array(r).fill("h0").join("+") : 0}`; }).join("|");
  execFileSync("ffmpeg", [...args, "-filter_complex", files.length > 1 ? `${sc};${files.map((_, i) => `[s${i}]`).join("")}xstack=inputs=${files.length}:layout=${lay}:fill=gray` : `[0]scale=${tw}:-2`, "-frames:v", "1", "-q:v", "3", out]); files.forEach((f) => fs.unlinkSync(f)); void rows;
  console.log(out, errs.length ? "\nCONSOLE ERRORS:\n" + [...new Set(errs)].join("\n") : "no console errors");
} finally { await b.close(); done(); }
