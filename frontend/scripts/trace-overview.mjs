// Usage: node scripts/trace-overview.mjs <outDir> [url] [WxH]
// Records a full top→bottom scroll video, per-request network inventory and rAF frame-interval stats.
// Evidence only: a recording does not prove code-level functionality (Overview v3 brief §01).
import { chromium } from "@playwright/test";
import fs from "node:fs";
import path from "node:path";

const [out, url = "http://127.0.0.1:3100/", size = "1440x900"] = process.argv.slice(2);
const [width, height] = size.split("x").map(Number);
fs.mkdirSync(out, { recursive: true });
const browser = await chromium.launch();
const ctx = await browser.newContext({ viewport: { width, height }, recordVideo: { dir: out, size: { width: Math.min(width, 1280), height: Math.round(Math.min(width, 1280) * height / width) } } });
const page = await ctx.newPage();
const reqs = [];
const errors = [];
page.on("console", (m) => m.type() === "error" && errors.push(m.text()));
page.on("pageerror", (e) => errors.push(`pageerror ${e.message}`));
page.on("requestfinished", async (r) => {
  const res = await r.response();
  const sizes = await r.sizes().catch(() => null);
  reqs.push({ url: r.url().replace(/^https?:\/\/[^/]+/, ""), type: r.resourceType(), status: res?.status(), bytes: sizes?.responseBodySize ?? null, external: !r.url().startsWith(new URL(url).origin) });
});
await page.goto(url, { waitUntil: "networkidle" });
const total = await page.evaluate(() => document.documentElement.scrollHeight);
// sample frame intervals while wheel-scrolling at a steady human-ish pace
await page.evaluate(() => { window.__iv = []; let last = performance.now(); const tick = (t) => { window.__iv.push(t - last); last = t; window.__raf = requestAnimationFrame(tick); }; window.__raf = requestAnimationFrame(tick); });
for (let y = 0; y < total; y += 120) { await page.mouse.wheel(0, 120); await page.waitForTimeout(50); }
await page.waitForTimeout(800);
const iv = await page.evaluate(() => { cancelAnimationFrame(window.__raf); return window.__iv.slice(5); });
iv.sort((a, b) => a - b);
const pct = (p) => +iv[Math.min(iv.length - 1, Math.floor(p * iv.length))].toFixed(1);
const sections = await page.evaluate(() => [...document.querySelectorAll("main section[id], main section[aria-labelledby]")].map((s) => ({ id: s.id || s.getAttribute("aria-labelledby"), h: Math.round(s.getBoundingClientRect().height), heading: s.querySelector("h1,h2")?.textContent?.trim().slice(0, 80) ?? null, links: [...s.querySelectorAll("a[href]")].map((a) => a.getAttribute("href")) })));
const canvases = await page.evaluate(() => document.querySelectorAll("canvas").length);
await ctx.close();
await browser.close();
const byType = {};
for (const r of reqs) { byType[r.type] ??= { n: 0, bytes: 0 }; byType[r.type].n++; byType[r.type].bytes += r.bytes ?? 0; }
const report = { url, viewport: size, scrollHeight: total, canvases, frameIntervalsMs: { n: iv.length, p50: pct(0.5), p95: pct(0.95), p99: pct(0.99), over33: iv.filter((x) => x > 33.4).length }, requests: reqs.length, external: reqs.filter((r) => r.external).map((r) => r.url), byType, errors, sections, requestList: reqs };
fs.writeFileSync(path.join(out, `trace-${size}.json`), JSON.stringify(report, null, 2));
console.log(JSON.stringify({ ...report, requestList: undefined, sections: sections.length }, null, 1));
