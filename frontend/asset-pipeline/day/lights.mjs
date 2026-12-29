// node lights.mjs CANAL.jpg OUT_DIR
// One real photograph (canal, paddy and palms at dusk, unsplash.com/photos/UmxmpCjWlG0) graded into four lights: dawn, day, dusk, night.
// The picture is mirrored, so the canal lies clear of the words on the left.
// Every version keeps the same framing, so fading between them changes the light and never the place.
import path from "node:path"; import sharp from "sharp";
const [src, out] = process.argv.slice(2);
const W = 2880; const { data, info } = await sharp(src).resize(W).flop().removeAlpha().raw().toBuffer({ resolveWithObject: true }); const H = info.height;
const clamp = (x, a = 0, b = 1) => Math.min(b, Math.max(a, x)); const step = (a, b, x) => { const t = clamp((x - a) / (b - a)); return t * t * (3 - 2 * t); }; const mix = (a, b, t) => a + (b - a) * t;
const lin = Float32Array.from({ length: 256 }, (_, i) => { const v = i / 255; return v <= .04045 ? v / 12.92 : ((v + .055) / 1.055) ** 2.4; }); const enc = (v) => { v = clamp(v); return 255 * (v <= .0031308 ? v * 12.92 : 1.055 * v ** (1 / 2.4) - .055); };
const hex = (h) => [1, 3, 5].map((i) => lin[parseInt(h.slice(i, i + 2), 16)]); const ramp = (stops, t) => { let i = 0; while (i < stops.length - 2 && t > stops[i + 1][0]) i++; const [a, ca] = stops[i], [b, cb] = stops[i + 1], k = clamp((t - a) / (b - a)); return [0, 1, 2].map((c) => mix(ca[c], cb[c], k)); };
// where the sky is: bright and above the tree line; palm leaves stay out of it by their darkness
let seed = 7; const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
const HORIZON = Number(process.env.HORIZON || .368); const lum = new Float32Array(W * H), sky = new Float32Array(W * H);
for (let i = 0; i < W * H; i++) { const y = Math.floor(i / W) / H; lum[i] = .2126 * lin[data[i * 3]] + .7152 * lin[data[i * 3 + 1]] + .0722 * lin[data[i * 3 + 2]]; sky[i] = step(.17, .36, lum[i]) * step(HORIZON + .012, HORIZON - .012, y); }
const LOOK = {
  day: { sky: [[0, hex("#3f7fbe")], [.55, hex("#8dbbe0")], [1, hex("#d9e8ef")]], gain: [1.12, 1.30, 1.42], lift: 1.12, grey: .06, keep: .16, haze: [hex("#cfe0ea"), .16] },
  dawn: { sky: [[0, hex("#8d86b8")], [.5, hex("#e0a7a6")], [1, hex("#ffd9b0")]], gain: [.86, .80, .96], lift: .84, grey: .18, keep: .25, haze: [hex("#f0c3b2"), .55] },
  night: { sky: [[0, hex("#070d24")], [.6, hex("#122248")], [1, hex("#2c3f6b")]], gain: [.17, .23, .40], lift: 1, grey: .74, keep: .04, haze: [hex("#2c4070"), .42] },
};
const save = async (name, buf) => { for (const [n, w, q] of [["l", 2880, 84], ["s", 1500, 82]]) { const f = await sharp(buf, { raw: { width: W, height: H, channels: 3 } }).resize(w).webp({ quality: q, effort: 5 }).toFile(path.join(out, `${name}-${n}.webp`)); console.log(name, n, Math.round(f.size / 1024) + " KB"); } };
await save("dusk", data);
for (const [name, L] of Object.entries(LOOK)) {
  const o = Buffer.alloc(W * H * 3);
  for (let i = 0; i < W * H; i++) {
    const y = Math.floor(i / W) / H, m = sky[i], t = clamp(y / HORIZON), c = ramp(L.sky, t), near = Math.exp(-(((y - HORIZON - .012) / (y > HORIZON + .012 ? .085 : .03)) ** 2)) * L.haze[1], dither = (rnd() - .5) * 1.6;
    for (let k = 0; k < 3; k++) { const v = lin[data[i * 3 + k]]; const ground = mix(v * L.gain[k], lum[i] * L.gain[k], L.grey) * L.lift; const s = mix(c[k], v * L.gain[k], L.keep); let r = mix(ground, s, m); r = mix(r, L.haze[0][k], near * (1 - m * .5)); o[i * 3 + k] = clamp(enc(r) + dither, 0, 255); }
  }
  if (name === "night") for (let n = 0; n < 1500; n++) { const x = Math.floor(rnd() * W), y = Math.floor(rnd() ** 1.25 * HORIZON * H * .96), i = y * W + x; if (sky[i] < .9) continue; const b = rnd() ** 5, r = b > .55 ? 1 : 0; for (let dy = -r; dy <= r; dy++) for (let dx = -r; dx <= r; dx++) { const j = (i + dy * W + dx) * 3; if (j < 0 || j > o.length - 3) continue; const a = (.22 + b * .78) * (dx || dy ? .35 : 1); for (let k = 0; k < 3; k++) o[j + k] = Math.max(o[j + k], o[j + k] + (255 - o[j + k]) * a * [.9, .94, 1][k]); } }
  await save(name, o);
}
