// node pack-stamps.mjs RENDER_DIR : lays the plants of the farm view out side by side, one sheet per crop, and writes the three kinds of ground.
import fs from "node:fs"; import path from "node:path"; import { fileURLToPath } from "node:url"; import sharp from "sharp";
const from = process.argv[2], to = path.join(path.dirname(fileURLToPath(import.meta.url)), "../../public/grain/farm"); fs.mkdirSync(to, { recursive: true });
// `cut` is the empty sky taken off the top; ripe paddy is turned from green towards straw, so ready and growing are told apart at a glance
const SHEETS = { growing: { n: 4, w: 400, h: 400, cut: 0.32, look: { brightness: 1.08, saturation: 1.12 } }, ready: { n: 4, w: 420, h: 420, cut: 0.32, look: { brightness: 1.16, saturation: 1.45, hue: -20 } }, rest: { n: 4, w: 220, h: 220, cut: 0, look: { brightness: 1.05, saturation: 1.05 } }, palm: { n: 3, w: 420, h: 560, cut: 0, look: { brightness: 1.1, saturation: 1.05 } } };
for (const [k, s] of Object.entries(SHEETS)) {
  const top = Math.round(s.h * s.cut), h = s.h - top;
  const cells = await Promise.all(Array.from({ length: s.n }, async (_, i) => ({ input: await sharp(await sharp(`${from}/${k}-${i}.png`).resize(s.w, s.h).png().toBuffer()).extract({ left: 0, top, width: s.w, height: h }).modulate(s.look).png().toBuffer(), left: i * s.w, top: 0 })));
  const o = await sharp({ create: { width: s.w * s.n, height: h, channels: 4, background: { r: 0, g: 0, b: 0, alpha: 0 } } }).composite(cells).webp({ quality: 82, alphaQuality: 92, effort: 6 }).toFile(`${to}/${k}.webp`); console.log(k, o.width, o.height, Math.round(o.size / 1024) + " KB");
}
for (const k of ["dry", "mud", "water"]) { const o = await sharp(`${from}/soil-${k}.png`).flatten({ background: "#6b5a44" }).resize(640).modulate({ brightness: k === "dry" ? 0.92 : 0.86, saturation: 1.12 }).webp({ quality: 74, effort: 6 }).toFile(`${to}/${k}.webp`); console.log(k, Math.round(o.size / 1024) + " KB"); }
