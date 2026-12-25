// Builds public/grain/delta/ (committed) from public/regional/ (git-ignored, made by `pnpm maps:refresh`).
//   node asset-pipeline/grain/delta.mjs [--preview DIR]
// Colour: Sentinel-2 true colour is turned back into reflectance, cleared of haze band by band, passed through a camera-like
// spectral crossover, lit for half past eight in the morning from the elevation model (slope light, cast shadow) and toned. Nothing is painted in.
// still-wide.webp and still-tall.webp are not made here: they are the scene itself, shot in reduced-motion mode with the words hidden.
import fs from "node:fs"; import path from "node:path"; import { fileURLToPath } from "node:url"; import sharp from "sharp";
const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), "../.."), SRC = path.join(ROOT, "public/regional"), OUT = path.join(ROOT, "public/grain/delta");
const PRE = process.argv.includes("--preview") ? process.argv[process.argv.indexOf("--preview") + 1] : null;
sharp.concurrency(2); fs.mkdirSync(OUT, { recursive: true });
const NEW = "2026-12-10", OLD = "2026-11-20", W = 2048, H = 1709, N = W * H;
const meta = JSON.parse(fs.readFileSync(path.join(SRC, "satellite.json"), "utf8")); const [w0, s0, e0, n0] = meta.bbox;
/** Kilometres on the ground across the picture (Mercator, so one scale both ways). */
const KM = 6378.137 * Math.cos((16.48 * Math.PI) / 180) * ((e0 - w0) * Math.PI) / 180, KMZ = (KM * H) / W, PX = KM / W;
const EXAG = 1.45, SUN = { az: 126, el: 25.2 }; // about 8.30 am on 10 December at 16.5 N 80.6 E
const clamp = (x, a = 0, b = 1) => (x < a ? a : x > b ? b : x), sm = (a, b, x) => { const t = clamp((x - a) / (b - a)); return t * t * (3 - 2 * t); };
const grey = (a, w, h) => sharp(Buffer.from(a.buffer, a.byteOffset, a.byteLength), { raw: { width: w, height: h, channels: 1 } });

function blur(src, w, h, r, times = 2) { // running box blur, twice is close to a gaussian
  let a = Float32Array.from(src), b = new Float32Array(a.length); const n = 2 * r + 1;
  for (let k = 0; k < times; k++) {
    for (let y = 0; y < h; y++) { let s = 0; const o = y * w; for (let i = -r; i <= r; i++) s += a[o + clamp(i, 0, w - 1)]; for (let x = 0; x < w; x++) { b[o + x] = s / n; s += a[o + Math.min(w - 1, x + r + 1)] - a[o + Math.max(0, x - r)]; } }
    for (let x = 0; x < w; x++) { let s = 0; for (let i = -r; i <= r; i++) s += b[clamp(i, 0, h - 1) * w + x]; for (let y = 0; y < h; y++) { a[y * w + x] = s / n; s += b[Math.min(h - 1, y + r + 1) * w + x] - b[Math.max(0, y - r) * w + x]; } }
  }
  return a;
}
function pct(a, p, keep) { const v = []; for (let i = 0; i < a.length; i += 7) if (!keep || keep(i)) v.push(a[i]); v.sort((x, y) => x - y); return v[Math.floor(v.length * p)]; }

// ---------- elevation, Terrarium tiles at zoom 13 resampled onto the picture ----------
async function height() {
  const Z = 13, x0 = 5928, y0 = 3713, S = 1280, M = new Float32Array(S * S);
  for (let x = 0; x < 5; x++) for (let y = 0; y < 5; y++) { const { data, info } = await sharp(path.join(SRC, `dem/${Z}/${x0 + x}/${y0 + y}.png`)).removeAlpha().raw().toBuffer({ resolveWithObject: true }); for (let j = 0; j < 256; j++) for (let i = 0; i < 256; i++) { const k = (j * 256 + i) * info.channels; M[(y * 256 + j) * S + x * 256 + i] = data[k] * 256 + data[k + 1] + data[k + 2] / 256 - 32768; } }
  const n = 2 ** Z, tx = (lon) => ((lon + 180) / 360) * n, ty = (lat) => ((1 - Math.log(Math.tan((lat * Math.PI) / 180) + 1 / Math.cos((lat * Math.PI) / 180)) / Math.PI) / 2) * n;
  const L = (tx(w0) - x0) * 256, R = (tx(e0) - x0) * 256, T = (ty(n0) - y0) * 256, B = (ty(s0) - y0) * 256;
  const w = W / 2, h = Math.round(H / 2), out = new Float32Array(w * h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const u = clamp(L + ((x + .5) / w) * (R - L) - .5, 0, S - 1.01), v = clamp(T + ((y + .5) / h) * (B - T) - .5, 0, S - 1.01), i = u | 0, j = v | 0, a = u - i, b = v - j, o = j * S + i; out[y * w + x] = (M[o] * (1 - a) + M[o + 1] * a) * (1 - b) + (M[o + S] * (1 - a) + M[o + S + 1] * a) * b; }
  // the model sees roofs and trees on the plain as bumps: the plain is levelled, the hills are kept
  const wide = blur(out, w, h, 14), soft = blur(out, w, h, 1); for (let i = 0; i < out.length; i++) { const k = sm(26, 52, soft[i]); out[i] = wide[i] * 0 + 20 * (1 - k) + soft[i] * k; }
  return { h: blur(out, w, h, 1, 1), sharp: out, w, H: h };
}
/** Sunlight on the ground at `sun`, relative to level ground, with cast shadow. */
function light(D, sun) {
  const { w, H: hh } = D, h = D.sharp, km = KM / w, el = (sun.el * Math.PI) / 180, az = (sun.az * Math.PI) / 180, dx = Math.sin(az), dz = -Math.cos(az), t = Math.tan(el), out = new Float32Array(w * hh), sh = new Float32Array(w * hh), Y = (EXAG / 1000);
  const at = (x, y) => { const i = clamp(x, 0, w - 1.01), j = clamp(y, 0, hh - 1.01), a = i | 0, b = j | 0, p = i - a, q = j - b, o = b * w + a; return (h[o] * (1 - p) + h[o + 1] * p) * (1 - q) + (h[o + w] * (1 - p) + h[o + w + 1] * p) * q; };
  for (let y = 0; y < hh; y++) for (let x = 0; x < w; x++) {
    const gx = (at(x + 1, y) - at(x - 1, y)) * Y / (2 * km), gz = (at(x, y + 1) - at(x, y - 1)) * Y / (2 * km), l = Math.hypot(gx, gz, 1);
    out[y * w + x] = Math.max(0, (-gx * dx * Math.cos(el) - gz * dz * Math.cos(el) + Math.sin(el)) / l) / Math.sin(el);
    let near = 1; const y0 = h[y * w + x] * Y; for (let s = 1; s < 80; s++) { const d = s * 1.0, r = y0 + d * km * t; if (r > 300 * Y) break; const over = at(x + dx * d, y + dz * d) * Y - r; near = Math.min(near, clamp(.5 - over / (.006 + d * km * .035))); } sh[y * w + x] = near;
  }
  const s = blur(sh, w, hh, 1, 1); for (let i = 0; i < out.length; i++) out[i] *= s[i];
  return out;
}
/** How open the ground is to the sky: gullies darker, spurs lighter. Hills only. */
function relief(D) { const { sharp: h, w, H: hh } = D, a = blur(h, w, hh, 2, 2), b = blur(h, w, hh, 6, 2), o = new Float32Array(w * hh); for (let i = 0; i < o.length; i++) o[i] = clamp(1 + ((h[i] - a[i]) / 9) * .5 + ((h[i] - b[i]) / 34) * .35, .55, 1.5); return o; }
const up = (a, w, h) => { const o = new Float32Array(N); for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) { const u = clamp((x + .5) * w / W - .5, 0, w - 1.01), v = clamp((y + .5) * h / H - .5, 0, h - 1.01), i = u | 0, j = v | 0, p = u - i, q = v - j, k = j * w + i; o[y * W + x] = (a[k] * (1 - p) + a[k + 1] * p) * (1 - q) + (a[k + w] * (1 - p) + a[k + w + 1] * p) * q; } return o; };

// ---------- masks from the index data ----------
async function index(date) { const { data } = await sharp(path.join(SRC, `s2/${date}-idx.png`)).removeAlpha().raw().toBuffer({ resolveWithObject: true }); const v = new Uint8Array(N), m = new Uint8Array(N), ok = new Uint8Array(N); for (let i = 0; i < N; i++) { v[i] = data[i * 3]; m[i] = data[i * 3 + 1]; ok[i] = data[i * 3 + 2]; } return { v, m, ok }; }
async function reflectance(date) { const { data } = await sharp(path.join(SRC, `s2/${date}-rgb.jpg`)).raw().toBuffer({ resolveWithObject: true }); const lut = Float32Array.from({ length: 256 }, (_, c) => (c / 255) ** (1 / .85) / 3.2); const c = [0, 1, 2].map(() => new Float32Array(N)); for (let i = 0; i < N; i++) for (let k = 0; k < 3; k++) c[k][i] = lut[data[i * 3 + k]]; return c; }
function water(ix, rgb) {
  // canals from the reference map let thin, mixed pixels count as water; elsewhere only clear water does
  const line = new Uint8Array(N); const geo = JSON.parse(fs.readFileSync(path.join(SRC, "reference.json"), "utf8")); const my = (lat) => Math.log(Math.tan(Math.PI / 4 + (lat * Math.PI) / 360));
  const X = (lon) => ((lon - w0) / (e0 - w0)) * W, Yy = (lat) => ((my(n0) - my(lat)) / (my(n0) - my(s0))) * H;
  for (const f of geo.features) if (f.properties.kind === "water") { const c = f.geometry.coordinates; for (let i = 1; i < c.length; i++) { const a = [X(c[i - 1][0]), Yy(c[i - 1][1])], b = [X(c[i][0]), Yy(c[i][1])], n = Math.ceil(Math.hypot(a[0] - b[0], a[1] - b[1])) + 1; for (let k = 0; k <= n; k++) { const px = a[0] + (b[0] - a[0]) * k / n, py = a[1] + (b[1] - a[1]) * k / n; for (let dy = -5; dy <= 5; dy++) for (let dx = -5; dx <= 5; dx++) { const x = Math.round(px + dx), y = Math.round(py + dy); if (dx * dx + dy * dy <= 26 && x >= 0 && y >= 0 && x < W && y < H) line[y * W + x] = 1; } } } }
  const cand = new Uint8Array(N); for (let i = 0; i < N; i++) { const v = ix.v[i], lum = rgb[0][i]; cand[i] = v < 112 || (line[i] && v < 142 && lum < .075) ? 1 : 0; }
  const seen = new Uint8Array(N), keep = new Uint8Array(N), q = new Int32Array(N);
  for (let s = 0; s < N; s++) { if (!cand[s] || seen[s]) continue; let a = 0, b = 0; q[b++] = s; seen[s] = 1; while (a < b) { const i = q[a++], x = i % W; for (const j of [x ? i - 1 : -1, x < W - 1 ? i + 1 : -1, i - W, i + W]) if (j >= 0 && j < N && cand[j] && !seen[j]) { seen[j] = 1; q[b++] = j; } } let sure = 0; for (let k = 0; k < b; k++) if (ix.v[q[k]] < 116) sure++; if (b >= 26 && sure > b * .3) for (let k = 0; k < b; k++) keep[q[k]] = 1; }
  const f = new Float32Array(N); for (let i = 0; i < N; i++) f[i] = keep[i] ? sm(150, 104, ix.v[i]) * .5 + .5 : 0; return { soft: blur(f, W, H, 1, 1), line };
}
function crop(ix, rgb, wet, hUp) {
  const [r, g, b] = rgb; const lum = Float32Array.from(r, (x, i) => (x + g[i] + b[i]) / 3), m1 = blur(lum, W, H, 2, 1), m2 = blur(lum.map((x) => x * x), W, H, 2, 1); const built = new Float32Array(N), sand = new Float32Array(N), river = new Float32Array(N);
  for (let i = 0; i < N; i++) { const v = ix.v[i], sum = r[i] + g[i] + b[i], tint = (r[i] - b[i]) / (sum + 1e-4); const rough = Math.sqrt(Math.max(0, m2[i] - m1[i] ** 2)); built[i] = v < 176 && tint < .19 && m1[i] > .07 && rough > .0125 && wet[i] < .3 ? 1 : 0; sand[i] = r[i] > .235 && v < 158 && tint > .12 ? 1 : 0; river[i] = wet[i] > .5 ? 1 : 0; }
  const bt = blur(built, W, H, 4), bw = blur(built, W, H, 11), sd = blur(sand, W, H, 7), rv = blur(river, W, H, 26), out = new Float32Array(N);
  for (let i = 0; i < N; i++) out[i] = (1 - sm(.34, .56, bt[i]) * sm(.16, .34, bw[i])) * (1 - sm(.12, .3, sd[i])) * (1 - sm(.3, .6, wet[i])) * (1 - sm(38, 56, hUp[i])) * (1 - sm(.3, .55, rv[i]));
  const o = blur(out, W, H, 3, 1); for (let i = 0; i < N; i++) o[i] = sm(.5, .85, o[i]); return blur(o, W, H, 1, 1);
}

// ---------- colour ----------
async function colour(date, D, ix, wet, hUp) {
  const c = await reflectance(date); const land = (i) => wet[i] < .05 && ix.ok[i] > 0;
  const dark = c.map((a) => pct(a, .004, land)); console.log(date, "dark object", dark.map((x) => x.toFixed(4)).join(" "));
  const sun = up(light(D, SUN), D.w, D.H), was = up(light(D, { az: 154, el: 46.4 }), D.w, D.H), open = up(relief(D), D.w, D.H);
  // the source was flattened for slope and over-corrected on the far side of each hill: measure that and take it out
  let n = 0, sx = 0, sy = 0, sxx = 0, sxy = 0; for (let i = 0; i < N; i += 3) if (hUp[i] > 70) { const x = was[i], y = Math.log(c[1][i] + .004); n++; sx += x; sy += y; sxx += x * x; sxy += x * y; } const slope = (n * sxy - sx * sy) / (n * sxx - sx * sx); console.log("  hill over-correction", slope.toFixed(3));
  const out = [0, 1, 2].map(() => new Float32Array(N)); const SUNC = [1.05, .985, .875], SKY = [.88, 1.0, 1.2]; const [r, g, b] = c;
  for (let i = 0; i < N; i++) {
    const hill = sm(40, 70, hUp[i]); const fix = hill ? Math.exp(-slope * (was[i] - 1) * hill) : 1;
    let R = Math.max(.0015, r[i] - dark[0] * .66) * fix, G = Math.max(.0015, g[i] - dark[1] * .60) * fix, B = Math.max(.0015, b[i] - dark[2] * .78) * fix;
    // a camera's colour filters overlap, the satellite's do not: this is what makes real greens olive rather than emerald
    let r1 = .80 * R + .24 * G - .02 * B, g1 = .10 * R + .84 * G + .04 * B, b1 = .03 * R + .15 * G + .82 * B;
    // burnt stubble and deep shade carry almost no colour of their own
    { const l = (r1 + g1 + b1) / 3, k = .75 * (1 - sm(.012, .045, l)) * (1 - wet[i]); r1 += (l * 1.06 - r1) * k; g1 += (l - g1) * k; b1 += (l * .88 - b1) * k; }
    g1 = Math.max(g1, (r1 + b1) * .497); // bare and burnt soil is brown, never mauve
    const s = Math.min(2.1, sun[i]) * (1 + (open[i] - 1) * .6), sky = (1 + .75 * hill) * open[i] ** 1.5; r1 *= SUNC[0] * s * .74 + SKY[0] * .26 * sky; g1 *= SUNC[1] * s * .74 + SKY[1] * .26 * sky; b1 *= SUNC[2] * s * .74 + SKY[2] * .26 * sky;
    out[0][i] = r1; out[1][i] = g1; out[2][i] = b1;
  }
  const lum = new Float32Array(N); for (let i = 0; i < N; i++) lum[i] = .3 * out[0][i] + .6 * out[1][i] + .1 * out[2][i];
  const fine = blur(lum, W, H, 1, 1), broad = blur(lum, W, H, 40, 2); const buf = Buffer.alloc(N * 3); const E = 4.1;
  for (let i = 0; i < N; i++) {
    const water = wet[i], L = lum[i] + 1e-5; // crisp edges on land, calm water, gentle local contrast
    const k = (1 - water) * .75, crisp = clamp((L + (L - fine[i]) * k) / L, .6, 1.6), local = Math.pow(L / (broad[i] + 1e-4), .10);
    for (let q = 0; q < 3; q++) { let x = out[q][i] * crisp * local * E; x = (x * (1 + x / 3.2)) / (1 + x * .78); x = clamp(x); let y = x <= .0031308 ? 12.92 * x : 1.055 * x ** (1 / 2.4) - .055; y = y + .055 * Math.sin((y - .5) * Math.PI * 2) * -1 * .85; buf[i * 3 + q] = Math.round(clamp(y) * 255); }
  }
  return buf;
}

// ---------- weather: a tileable field, R broad billows, G fine billows, B soft patches, A unused ----------
function weather(S = 512) {
  let seed = 7; const rnd = () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 4294967296; };
  const perlin = (f) => { const g = Array.from({ length: f * f }, () => { const a = rnd() * 6.28318; return [Math.cos(a), Math.sin(a)]; }); return (x, y) => { x *= f; y *= f; const i = Math.floor(x), j = Math.floor(y), a = x - i, b = y - j, q = (u, v) => { const G = g[(((j + v) % f + f) % f) * f + (((i + u) % f + f) % f)]; return G[0] * (a - u) + G[1] * (b - v); }, e = (t) => t * t * t * (t * (t * 6 - 15) + 10), u = e(a), v = e(b); return (q(0, 0) * (1 - u) + q(1, 0) * u) * (1 - v) + (q(0, 1) * (1 - u) + q(1, 1) * u) * v; }; };
  const worley = (f) => { const p = Array.from({ length: f * f }, () => [rnd(), rnd()]); return (x, y) => { x *= f; y *= f; const i = Math.floor(x), j = Math.floor(y); let d = 9; for (let v = -1; v < 2; v++) for (let u = -1; u < 2; u++) { const P = p[(((j + v) % f + f) % f) * f + (((i + u) % f + f) % f)]; d = Math.min(d, (i + u + P[0] - x) ** 2 + (j + v + P[1] - y) ** 2); } return 1 - Math.sqrt(d); }; };
  const oct = (mk, f, n, gain) => { const a = Array.from({ length: n }, (_, i) => mk(f * 2 ** i)); return (x, y) => { let s = 0, k = 1, t = 0; for (const o of a) { s += o(x, y) * k; t += k; k *= gain; } return s / t; }; };
  const p1 = oct(perlin, 3, 6, .55), w1 = oct(worley, 5, 4, .5), wx = oct(perlin, 3, 3, .5), wy = oct(perlin, 3, 3, .5), p2 = oct(perlin, 9, 5, .58), w2 = oct(worley, 14, 3, .5), p3 = oct(perlin, 3, 4, .45);
  const f = [0, 1, 2].map(() => new Float32Array(S * S));
  for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) { const u = x / S, v = y / S, i = y * S + x, a = u + wx(u, v) * .10, b = v + wy(u, v) * .10; f[0][i] = p1(a, b) * 1.1 + w1(a, b) * .55; f[1][i] = p2(a, b) + w2(a, b) * .6; f[2][i] = p3(a, b); }
  const buf = Buffer.alloc(S * S * 3); for (let k = 0; k < 3; k++) { const o = Array.from(f[k]).map((v, i) => [v, i]).sort((a, b) => a[0] - b[0]); for (let r = 0; r < o.length; r++) { const q = r / o.length; buf[o[r][1] * 3 + k] = Math.round(q * 255); } } // equalised: a threshold is then an exact share of sky
  return buf;
}

const D = await height(); const hUp = up(D.h, D.w, D.H); const ix = await index(NEW), rgb = await reflectance(NEW); const { soft: wet } = water(ix, rgb), field = crop(ix, rgb, wet, hUp);
const report = []; const save = async (img, name) => { const f = path.join(OUT, name); await img.toFile(f); report.push([name, fs.statSync(f).size]); };
const PH = 1536, PHh = Math.round((PH * H) / W);
const col = await colour(NEW, D, ix, wet, hUp); const cimg = () => sharp(col, { raw: { width: W, height: H, channels: 3 } });
await save(cimg().webp({ quality: 88, effort: 6, smartSubsample: true }), "colour-2048.webp"); await save(cimg().resize(PH, PHh, { kernel: "lanczos3" }).webp({ quality: 78, effort: 6, smartSubsample: true }), "colour-phone.webp");
// crop health is smoothed by nothing: one stored value is one 10 m pixel
await save(grey(ix.v, W, H).webp({ quality: 93, effort: 6 }), "health-2048.webp"); await save(grey(ix.v, W, H).resize(PH, PHh).webp({ quality: 84, effort: 6 }), "health-phone.webp");
await save(grey(ix.m, W, H).resize(W / 2, Math.round(H / 2)).webp({ quality: 88, effort: 6 }), "leafwater.webp");
// one byte: 0..120 share of field, 135..255 share of water, so the two never bleed into each other
const mask = new Uint8Array(N); for (let i = 0; i < N; i++) mask[i] = wet[i] > .08 ? 135 + Math.round(wet[i] * 8) * 15 : Math.round(field[i] * 6) * 20;
await save(grey(mask, W, H).webp({ lossless: true, effort: 6 }), "mask-2048.webp"); await save(grey(mask, W, H).resize(PH, PHh, { kernel: "nearest" }).webp({ lossless: true, effort: 6 }), "mask-phone.webp");
const hs = new Uint8Array(D.w * D.H); for (let i = 0; i < hs.length; i++) hs[i] = clamp(Math.round(D.h[i] - 20), 0, 255); await save(grey(hs, D.w, D.H).resize(512, 428).webp({ lossless: true, effort: 6 }), "height.webp");
await save(sharp(weather(), { raw: { width: 512, height: 512, channels: 3 } }).webp({ quality: 82, effort: 6, smartSubsample: true }), "weather.webp");

const back = await sharp(path.join(OUT, "health-2048.webp")).extractChannel(0).raw().toBuffer(); let e2 = 0, bias = 0; for (let i = 0; i < N; i++) { const d = (back[i] - ix.v[i]) / 127.5; e2 += d * d; bias += d; } console.log("health stored to within", Math.sqrt(e2 / N).toFixed(4), "rms, bias", (bias / N).toFixed(4));
const geo = JSON.parse(fs.readFileSync(path.join(SRC, "reference.json"), "utf8")); const places = geo.features.filter((f) => f.properties.kind === "place" && f.properties.name).map((f) => [f.properties.name, +f.geometry.coordinates[0].toFixed(4), +f.geometry.coordinates[1].toFixed(4)]);
fs.writeFileSync(path.join(ROOT, "grain/sections/delta/places.ts"), `// Written by asset-pipeline/grain/delta.mjs. Place names: OpenStreetMap contributors.\nexport const BBOX = { w: ${w0}, s: ${s0}, e: ${e0}, n: ${n0} };\n/** Kilometres across the picture and down it, and the vertical scale used on the hills. */\nexport const LAND = { x: ${KM.toFixed(3)}, z: ${KMZ.toFixed(3)}, exaggeration: ${EXAG} };\n/** Direction to the sun at about 8.30 am on 10 December: south-east, 25 degrees up. */\nexport const SUN = { azimuth: ${SUN.az}, elevation: ${SUN.el} };\nexport const PLACES: readonly (readonly [string, number, number])[] = [\n${places.map((p) => `  ${JSON.stringify(p)},`).join("\n")}\n];\n`);
if (PRE) { await cimg().extract({ left: 480, top: 640, width: 420, height: 700 }).resize(840).jpeg({ quality: 90 }).toFile(path.join(PRE, "b-hill.jpg")); await cimg().resize(1400).jpeg({ quality: 90 }).toFile(path.join(PRE, "b-colour.jpg")); await cimg().extract({ left: 950, top: 1100, width: 700, height: 500 }).resize(1400).jpeg({ quality: 90 }).toFile(path.join(PRE, "b-crop.jpg")); await grey(mask, W, H).resize(1400, null, { kernel: "nearest" }).jpeg().toFile(path.join(PRE, "b-mask.jpg")); await sharp(path.join(OUT, "weather.webp")).jpeg().toFile(path.join(PRE, "b-weather.jpg")); }
if (!process.argv.includes("--quick")) { const oi = await index(OLD), ob = await reflectance(OLD), { soft: ow } = water(oi, ob); const oc = await colour(OLD, D, oi, ow, hUp); await save(sharp(oc, { raw: { width: W, height: H, channels: 3 } }).webp({ quality: 74, effort: 6, smartSubsample: true }), "colour-2026-11-20.webp"); }
console.table(report.map(([n, b]) => ({ file: n, KB: Math.round(b / 1024) }))); console.log("km", KM.toFixed(2), KMZ.toFixed(2), "m/px", (PX * 1000).toFixed(2));
