// Builds the redesign's image set into public/story/v2/ from assets already in the repo.
// Sources: Pexels/Unsplash photos used by the overview scenes (credits in each scene.json), the
// Sentinel-2 pass downloaded by `pnpm maps:refresh` (Copernicus, free and open with attribution), and the
// supplied logo (artwork unchanged; only its white backing is removed by un-multiplying from white).
//   node scripts/build-redesign-assets.mjs
import { createRequire } from "node:module";
import { mkdir, access } from "node:fs/promises";
import { realpathSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
// sharp ships with Next (optional dependency); resolve it from Next's own folder
const sharp = createRequire(realpathSync(join(ROOT, "node_modules/next/package.json")))("sharp");
const OUT = join(ROOT, "public/story/v2");
const scenes = join(ROOT, "public/overview/scenes");

const photos = [
  { name: "terraces", src: join(scenes, "ch01-sky/bg_3840.avif"), widths: [960, 1600, 2560] },
  { name: "seedlings", src: join(scenes, "ch03-furrow/bg_3840.avif"), widths: [960, 1600, 2560] },
];

async function photo({ name, src, widths }) {
  for (const w of widths) {
    const img = sharp(src).resize({ width: w, withoutEnlargement: true });
    await img.clone().avif({ quality: 58, effort: 6 }).toFile(join(OUT, `${name}-${w}.avif`));
    await img.clone().webp({ quality: 80 }).toFile(join(OUT, `${name}-${w}.webp`));
  }
}

/** The drop-on-leaf foreground keeps its alpha: it floats over the page as a specimen. The full frame (drop over
 *  its own background plate) is also built for the "Verify" panel. */
async function specimen() {
  const fgSrc = join(scenes, "ch02-drop/fg_3840.avif");
  const full = await sharp(join(scenes, "ch02-drop/bg_3840.avif")).composite([{ input: await sharp(fgSrc).toBuffer() }]).toBuffer();
  for (const w of [960, 1600, 2560]) {
    const img = sharp(full).resize({ width: w });
    await img.clone().avif({ quality: 58, effort: 6 }).toFile(join(OUT, `dropleaf-${w}.avif`));
    await img.clone().webp({ quality: 82 }).toFile(join(OUT, `dropleaf-${w}.webp`));
  }
  const src = join(scenes, "ch02-drop/fg_3840.avif");
  for (const w of [900, 1600]) {
    await sharp(src).resize({ width: w }).trim().webp({ quality: 86, alphaQuality: 90 }).toFile(join(OUT, `drop-${w}.webp`));
  }
}

async function sentinel() {
  const rgb = join(ROOT, "public/regional/s2/2026-12-10-rgb.jpg");
  const idx = join(ROOT, "public/regional/s2/2026-12-10-idx.png");
  if (!(await access(rgb).then(() => true, () => false))) return console.warn("sentinel: run pnpm maps:refresh first; skipped");
  await sharp(rgb).modulate({ saturation: 1.08 }).webp({ quality: 82 }).toFile(join(OUT, "sentinel-rgb.webp"));
  // NDVI rendered with the app's own ramp; cloud/no-data pixels shown in neutral bone.
  const { data, info } = await sharp(idx).raw().toBuffer({ resolveWithObject: true });
  const stops = [[0.1, [233, 227, 201]], [0.3, [197, 217, 154]], [0.5, [134, 182, 92]], [0.7, [63, 127, 58]], [0.9, [31, 90, 44]]];
  const out = Buffer.alloc(info.width * info.height * 3);
  for (let p = 0, i = 0; p < info.width * info.height; p++, i += info.channels) {
    const v = data[i] / 127.5 - 1;
    let c = stops[0][1];
    for (const [t, col] of stops) if (v >= t) c = col;
    if (data[i + 2] < 128) c = [222, 218, 206];
    out.set(c, p * 3);
  }
  await sharp(out, { raw: { width: info.width, height: info.height, channels: 3 } }).webp({ quality: 82 }).toFile(join(OUT, "sentinel-ndvi.webp"));
}


/** Height texture for the 3D delta: Copernicus DEM (terrarium tiles from maps:refresh, z13) resampled onto the
 *  Sentinel image's Web Mercator frame. Grey = metres between min and max (written to delta.json). */
async function terrain() {
  const meta = JSON.parse(await (await import("node:fs/promises")).readFile(join(ROOT, "public/regional/satellite.json"), "utf8"));
  const [w, s, e, n] = meta.bbox;
  const z = 13, R = 6378137, HALF = Math.PI * R, size = (2 * HALF) / 2 ** z;
  const mx = (lon) => (lon * HALF) / 180, my = (lat) => Math.log(Math.tan(Math.PI / 4 + (lat * Math.PI) / 360)) * R;
  const W = 512, H = Math.round((W * (my(n) - my(s))) / (mx(e) - mx(w)));
  const tiles = new Map();
  const tile = async (x, y) => {
    const k = `${x}/${y}`;
    if (!tiles.has(k)) tiles.set(k, await sharp(join(ROOT, `public/regional/dem/${z}/${x}/${y}.png`)).raw().toBuffer({ resolveWithObject: true }).catch(() => null));
    return tiles.get(k);
  };
  const h = new Float32Array(W * H);
  for (let j = 0; j < H; j++) for (let i = 0; i < W; i++) {
    const X = mx(w) + ((i + 0.5) / W) * (mx(e) - mx(w)) + HALF, Y = HALF - (my(n) - ((j + 0.5) / H) * (my(n) - my(s)));
    const tx = Math.floor(X / size), ty = Math.floor(Y / size);
    const t = await tile(tx, ty);
    if (!t) continue;
    const px = Math.min(255, Math.floor(((X / size) % 1) * 256)), py = Math.min(255, Math.floor(((Y / size) % 1) * 256));
    const o = (py * 256 + px) * t.info.channels;
    h[j * W + i] = t.data[o] * 256 + t.data[o + 1] + t.data[o + 2] / 256 - 32768;
  }
  let lo = Infinity, hi = -Infinity;
  for (const v of h) { lo = Math.min(lo, v); hi = Math.max(hi, v); }
  const grey = Buffer.from(h.map((v) => Math.round(((v - lo) / (hi - lo)) * 255)));
  await sharp(grey, { raw: { width: W, height: H, channels: 1 } }).blur(0.6).png().toFile(join(OUT, "delta-height.png"));
  const { writeFile } = await import("node:fs/promises");
  await writeFile(join(OUT, "delta.json"), JSON.stringify({ bbox: meta.bbox, date: meta.scenes[0].date, minM: Math.round(lo), maxM: Math.round(hi), width: W, height: H }));
  console.log(`terrain ${W}x${H}, ${Math.round(lo)}..${Math.round(hi)} m`);
}

async function logo() {
  const { data, info } = await sharp(join(ROOT, "public/brand/kairos-logo-trimmed.png")).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  for (let i = 0; i < data.length; i += 4) {
    const a = Math.max(255 - data[i], 255 - data[i + 1], 255 - data[i + 2]) / 255;
    if (a < 0.02) { data[i + 3] = 0; continue; }
    for (let k = 0; k < 3; k++) data[i + k] = Math.round(Math.min(255, Math.max(0, (data[i + k] - 255 * (1 - a)) / a)));
    data[i + 3] = Math.round(a * 255);
  }
  const img = sharp(data, { raw: { width: info.width, height: info.height, channels: 4 } });
  for (const w of [240, 480, 720]) await img.clone().resize({ width: w }).webp({ quality: 92, alphaQuality: 100 }).toFile(join(OUT, `logo-${w}.webp`));
}

await mkdir(OUT, { recursive: true });
for (const p of photos) await photo(p);
await specimen();
await sentinel();
await terrain();
await logo();
console.log("done");
