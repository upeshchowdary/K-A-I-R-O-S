// node asset-pipeline/grain/plant_web.mjs FRAMES_DIR OUT_DIR [--q 70] [--only 000,040]   Renders of plant.py -> public/grain/season/{d,p}/NNN.webp
// The water fades through half-transparent pixels that carry render noise; that noise is smoothed there and nowhere else, or the alpha channel would outweigh the plant.
import sharp from "sharp"; import fs from "node:fs"; import path from "node:path";
const [src, out, ...rest] = process.argv.slice(2); const opt = (k, d) => { const i = rest.indexOf(k); return i < 0 ? d : rest[i + 1]; };
const only = opt("--only", "")?.split(",").filter(Boolean); const q = +opt("--q", 70), aq = +opt("--aq", 80);
// --haze #dfe8ec in grain/styles/base.css: change it there and the frames must be exported again. It decodes to 223 231 235, which season.module.css uses as its ground.
const PAGE = [223, 232, 236], STRIP = 0.24, SOIL = 0.135;
const files = fs.readdirSync(src).filter((f) => /^(\d{3}|d_.*)\.png$/.test(f) && (!only.length || only.includes(f.slice(0, -4)))).sort();

function blur(a, w, h, r) {
  const t = new Float32Array(a.length), o = new Float32Array(a.length), n = 2 * r + 1;
  for (let y = 0; y < h; y++) { let s = 0; const at = (x) => a[y * w + Math.min(w - 1, Math.max(0, x))]; for (let x = -r; x <= r; x++) s += at(x); for (let x = 0; x < w; x++) { t[y * w + x] = s / n; s += at(x + r + 1) - at(x - r); } }
  for (let x = 0; x < w; x++) { let s = 0; const at = (y) => t[Math.min(h - 1, Math.max(0, y)) * w + x]; for (let y = -r; y <= r; y++) s += at(y); for (let y = 0; y < h; y++) { o[y * w + x] = s / n; s += at(y + r + 1) - at(y - r); } }
  return o;
}
async function clean(file) {
  const { data, info } = await sharp(file).ensureAlpha().raw().toBuffer({ resolveWithObject: true }); const { width: w, height: h } = info; const y0 = Math.floor(h * 0.74), H = h - y0, n = w * H, o0 = y0 * w;
  const ch = [0, 1, 2, 3].map(() => new Float32Array(n)); for (let i = 0; i < n; i++) { const p = (o0 + i) * 4, a = data[p + 3]; ch[3][i] = a; for (let c = 0; c < 3; c++) ch[c][i] = (data[p + c] * a) / 255; }
  const s = ch.map((c) => blur(blur(c, w, H, 3), w, H, 2));
  for (let i = 0; i < n; i++) { const p = (o0 + i) * 4, a = data[p + 3], sa = s[3][i]; if (a > 246) continue; const k = Math.max(0, 1 - Math.max(0, Math.abs(a - sa) - 14) / 14); if (!k) continue; const na = a + (sa - a) * k; if (na < 1) { data[p + 3] = 0; continue; } for (let c = 0; c < 3; c++) { const m = ch[c][i] + (s[c][i] - ch[c][i]) * k; data[p + c] = Math.min(255, Math.round((m * 255) / na)); } data[p + 3] = Math.round(na); }
  return sharp(data, { raw: { width: w, height: h, channels: 4 } });
}
/** Lays a finished size on the page's colour. After any resize, or the resampling would ring along the cut. */
async function lay(im) {
  const { data, info } = await im.raw().toBuffer({ resolveWithObject: true }); const { width: w, height: h } = info;
  // Alpha is dear, and only the day scale ever stands behind the plant: a strip on the left, above the soil. It is kept there; the rest is laid on the page's own colour.
  const xs = Math.round(w * STRIP), ys = Math.round(h * (1 - SOIL + 0.012));
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const p = (y * w + x) * 4, a = data[p + 3] < 3 ? 0 : data[p + 3]; if (x < xs && y < ys && a) continue; const k = a / 255;
    for (let c = 0; c < 3; c++) data[p + c] = Math.round(data[p + c] * k + PAGE[c] * (1 - k)); data[p + 3] = x < xs && y < ys ? 0 : 255;
  }
  return sharp(data, { raw: { width: w, height: h, channels: 4 } });
}
const onPhone = (i) => !(i % 4 === 2);                                    // phones get three frames in four
const sum = { d: 0, p: 0 }; for (const k of ["d", "p"]) fs.mkdirSync(path.join(out, k), { recursive: true });
for (const f of files) {
  const im = await clean(path.join(src, f)); const name = f.replace(".png", ".webp"); const webp = { alphaQuality: aq, effort: 6, smartSubsample: true, exact: true };
  const d = await (await lay(im.clone())).webp({ ...webp, quality: q }).toFile(path.join(out, "d", name)); sum.d += d.size;
  if (onPhone(parseInt(f, 10))) { const p = await (await lay(im.clone().resize(800, 1090, { kernel: "lanczos3" }))).webp({ ...webp, quality: q - 10 }).toFile(path.join(out, "p", name)); sum.p += p.size; }
}
const days = path.join(src, "days.json"); const ts = opt("--ts", ""); if (ts && fs.existsSync(days)) { const D = JSON.parse(fs.readFileSync(days, "utf8")); fs.writeFileSync(ts, `/** Written by asset-pipeline/grain/plant_web.mjs. The day each frame of the plant was grown to, and the frames that phones load. */\nexport const DAYS = [${D.join(", ")}];\nexport const PHONE = [${D.map((_, i) => i).filter(onPhone).join(", ")}];\n`); }
console.log(files.length, "frames, MB", (sum.d / 1e6).toFixed(2), (sum.p / 1e6).toFixed(2));
