// node asset-pipeline/account/field.mjs PHOTO.webp
// The photograph behind the sign-in pages: canal, paddy and coconut palms at low sun, unsplash.com/photos/UmxmpCjWlG0 (Unsplash licence).
// The mirrored copy kept in Git (tag before-cleanup-2026-12-25, frontend/public/day/dusk-l.webp) is turned back to how the place really lies.
// Writes the picture in two sizes and a small map of what is in it: red = water, green = plants that bend in the wind. account/scene/field.ts lights and moves it.
import sharp from "sharp";
const src = process.argv[2], OUT = new URL("../../public/account/", import.meta.url), to = (f) => decodeURIComponent(new URL(f, OUT).pathname).replace(/^\/(\w:)/, "$1");
const size = async (f) => console.log(f.size ? Math.round(f.size / 1024) + " KB" : "", f.width, f.height);
const real = await sharp(src).flop().removeAlpha().png().toBuffer();
await size(await sharp(real).avif({ quality: 56, effort: 6 }).toFile(to("field.avif")));
await size(await sharp(real).resize(1440).avif({ quality: 56, effort: 6 }).toFile(to("field-small.avif")));

const W = 720, HORIZON = 0.366, { data, info } = await sharp(real).resize(W).blur(0.8).raw().toBuffer({ resolveWithObject: true }), H = info.height, water = Buffer.alloc(W * H), plant = Buffer.alloc(W * H);
const step = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
for (let i = 0; i < W * H; i++) {
  const y = Math.floor(i / W) / H, [r, g, b] = data.subarray(i * 3, i * 3 + 3), top = Math.max(r, g, b, 1); if (y < HORIZON + 0.02) continue;
  water[i] = 255 * step(-0.02, 0.1, (b - Math.max(r, g) * 0.9) / top); // the only thing on the ground that is as blue as it is green
  plant[i] = 255 * step(0.02, 0.17, (g - r) / top) * step(0.15, 0.4, (g - b) / top);
}
const plane = (b, soft) => sharp(b, { raw: { width: W, height: H, channels: 1 } }).median(5).blur(soft).toColourspace("b-w").raw().toBuffer(), [w, p] = [await plane(water, 1.2), await plane(plant, 3)], map = Buffer.alloc(W * H * 3);
for (let i = 0; i < W * H; i++) { map[i * 3] = w[i]; map[i * 3 + 1] = Math.max(0, p[i] - w[i]); }
await size(await sharp(map, { raw: { width: W, height: H, channels: 3 } }).webp({ quality: 80 }).toFile(to("field-map.webp")));
