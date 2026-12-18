// Usage: node scripts/capture-depth-lab.mjs [outDir] [baseUrl] [sceneId] [--only=1920x1080] [--no-trace]
// Captures /lab/depth at 3840×2160, 1920×1080 and a 390×844 portrait at 6 scroll positions, then records a
// steady wheel-scroll performance trace at 1080p (rAF frame intervals, engine CPU per frame, long tasks).
// Headed Chromium with the GPU (ANGLE/D3D11) so the captures show the real WebGL output.
import { chromium } from "@playwright/test";
import fs from "node:fs";
import path from "node:path";

const args = process.argv.slice(2).filter((a) => !a.startsWith("--"));
const flags = new Set(process.argv.slice(2).filter((a) => a.startsWith("--")));
const out = path.resolve(args[0] ?? "../artifacts/frontend/depth-lab");
const base = args[1] ?? "http://127.0.0.1:3100";
const scene = args[2] ?? "";
const only = [...flags].find((f) => f.startsWith("--only="))?.slice(7);
fs.mkdirSync(out, { recursive: true });

const SIZES = [
  { name: "3840x2160", viewport: { width: 3840, height: 2160 }, deviceScaleFactor: 1 },
  { name: "1920x1080", viewport: { width: 1920, height: 1080 }, deviceScaleFactor: 1 },
  { name: "390x844", viewport: { width: 390, height: 844 }, deviceScaleFactor: 3, isMobile: true, hasTouch: true },
].filter((s) => !only || s.name === only);
// calm · storm approaching · first drops / wet rock · heavy rain + lens · heavy (later) · golden preview
// --story: the ch01–ch03 preview route (/preview/story) instead of the lab
const STORY = flags.has("--story");
const HOOK = STORY ? "__depthStory" : "__depthLab";
const POSITIONS = STORY ? [0.03, 0.279, 0.32, 0.34, 0.391, 0.468, 0.596, 0.745, 0.864] : [0.03, 0.3, 0.48, 0.64, 0.76, 0.99];
const SETTLE_MS = STORY ? {} : { 0.64: 4500, 0.76: 3000 };
// frame-time traces: 1080p and the owner's 4K review size (both on the forced high-performance GPU)
const TRACE_SIZES = ([...flags].find((f) => f.startsWith("--trace="))?.slice(8) ?? "1920x1080,3840x2160").split(",");

const browser = await chromium.launch({
  headless: false,
  // --force_high_performance_gpu: on hybrid laptops Chromium otherwise renders on the integrated GPU
  args: ["--ignore-gpu-blocklist", "--enable-gpu", "--use-angle=d3d11", "--force_high_performance_gpu", "--window-position=0,0"],
});
const url = STORY ? `${base}/preview/story` : `${base}/lab/depth${scene ? `?scene=${scene}` : ""}`;
const report = { url, captures: [], errors: [] };

for (const size of SIZES) {
  const ctx = await browser.newContext({ ...size, reducedMotion: "no-preference" });
  const page = await ctx.newPage();
  page.on("console", (m) => (m.type() === "error" || /CSP|Content Security/.test(m.text())) && report.errors.push(`${size.name} console: ${m.text()}`));
  page.on("pageerror", (e) => report.errors.push(`${size.name} pageerror: ${e.message}`));
  await page.goto(url, { waitUntil: "load" });
  try { await page.waitForFunction(() => ((h) => window[h]?.state?.ready === true), HOOK, { timeout: 90_000 }); }
  catch (e) { console.error("not ready:", await page.evaluate((h) => window[h]?.state?.error ?? null, HOOK), report.errors); throw e; }
  const gpu = await page.evaluate(() => {
    const gl = document.querySelector("canvas")?.getContext("webgl2");
    const ext = gl?.getExtension("WEBGL_debug_renderer_info");
    return { tier: (window.__depthLab ?? window.__depthStory)?.tier, renderer: ext ? gl.getParameter(ext.UNMASKED_RENDERER_WEBGL) : null };
  });
  await page.evaluate(() => document.fonts.ready);
  await page.waitForTimeout(2500);
  const dir = path.join(out, size.name);
  fs.mkdirSync(dir, { recursive: true });
  for (const p of POSITIONS) {
    await page.evaluate(([h, v]) => window[h].seek(v), [HOOK, p]);
    await page.waitForTimeout(SETTLE_MS[p] ?? 1500);
    const file = path.join(dir, `p${String(Math.round(p * 100)).padStart(2, "0")}.png`);
    await page.screenshot({ path: file });
    const st = await page.evaluate((h) => { const s = window[h].state; return { phase: s.phase, progress: s.progress, ch: Object.fromEntries(Object.entries(s.ch).filter(([, v]) => typeof v === "number")), debug: { ...s.debug }, frames: s.frames }; }, HOOK);
    report.captures.push({ size: size.name, p, file: path.relative(out, file), gpu, ...st });
    console.log(size.name, p, st.phase);
  }
  await ctx.close();
}

// ---- performance trace (1080p, wheel scroll top → bottom → top at a steady human pace)
report.traces = [];
for (const tsize of flags.has("--no-trace") ? [] : TRACE_SIZES) {
  const [tw, th] = tsize.split("x").map(Number);
  const ctx = await browser.newContext({ viewport: { width: tw, height: th }, deviceScaleFactor: 1 });
  const page = await ctx.newPage();
  await page.goto(url, { waitUntil: "load" });
  await page.waitForFunction(() => ((h) => window[h]?.state?.ready === true), HOOK, { timeout: 90_000 });
  await page.waitForTimeout(1500);
  await page.evaluate(() => {
    window.__iv = []; window.__long = [];
    new PerformanceObserver((l) => l.getEntries().forEach((e) => window.__long.push(Math.round(e.duration)))).observe({ type: "longtask", buffered: false });
    let last = performance.now();
    const tick = (t) => { window.__iv.push(t - last); last = t; window.__raf = requestAnimationFrame(tick); };
    window.__raf = requestAnimationFrame(tick);
    (window.__depthLab ?? window.__depthStory).state.cpuMs.length = 0;
  });
  await page.mouse.move(tw / 2, th / 2);
  const total = await page.evaluate(() => document.documentElement.scrollHeight - innerHeight);
  for (let y = 0; y < total; y += 80) { await page.mouse.wheel(0, 80); await page.waitForTimeout(32); }
  await page.waitForTimeout(800);
  for (let y = total; y > 0; y -= 160) { await page.mouse.wheel(0, -160); await page.waitForTimeout(32); }
  await page.waitForTimeout(800);
  const r = await page.evaluate(() => { cancelAnimationFrame(window.__raf); return { iv: window.__iv.slice(10), long: window.__long, cpu: (window.__depthLab ?? window.__depthStory).state.cpuMs.slice() }; });
  const stats = (a) => { const s = a.slice().sort((x, y) => x - y); const q = (p) => +s[Math.min(s.length - 1, Math.floor(p * s.length))].toFixed(2); return { n: s.length, p50: q(0.5), p95: q(0.95), p99: q(0.99), max: +s[s.length - 1].toFixed(2) }; };
  const iv = stats(r.iv);
  const trace = { viewport: tsize, frameIntervalMs: iv, fpsMean: +(1000 / (r.iv.reduce((a, b) => a + b, 0) / r.iv.length)).toFixed(1), engineCpuMs: r.cpu.length ? stats(r.cpu) : null, longTasksMs: r.long, over16_7ms: r.iv.filter((x) => x > 16.7).length, over20ms: r.iv.filter((x) => x > 20).length };
  report.traces.push(trace);
  console.log(JSON.stringify(trace, null, 1));
  await ctx.close();
}
await browser.close();
fs.writeFileSync(path.join(out, "report.json"), JSON.stringify(report, null, 2));
console.log(`errors: ${report.errors.length}`, report.errors.slice(0, 10));
