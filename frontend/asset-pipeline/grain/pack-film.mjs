// node pack-film.mjs SRC_DIR wide|tall : grades the rendered frames and writes the web sequence.
// Quiet frames (up to HEAVY) are WebP. The busy middle is AVIF, every second frame: it passes at speed and the player zooms between
// frames. `alt/` holds small WebP copies of the AVIF frames for browsers that cannot decode them.
import fs from "node:fs"; import path from "node:path"; import { execFileSync } from "node:child_process"; import { fileURLToPath } from "node:url"; import sharp from "sharp";
const [src, set] = process.argv.slice(2); const tall = set === "tall"; const here = path.dirname(fileURLToPath(import.meta.url));
const out = path.join(here, "../../public/grain/film", set); fs.mkdirSync(path.join(out, "alt"), { recursive: true });
const FULL = tall ? 864 : 1920, FAST = tall ? 720 : 1600, ALT = tall ? 540 : 1200, HEAVY = 36, REST = 109, LAST = 119;
// One grade for the whole film: a touch of warmth in the shadows (the sky fill turns gold husks olive) and deeper blue for the type.
const G = "colorbalance=rs=.035:gs=.004:bs=-.03:rm=.02:bm=-.015,eq=contrast=1.06:saturation=1.10:gamma=.86";
const list = []; let main = 0, alt = 0;
for (let i = 0; i <= LAST; i++) {
  const id = String(i).padStart(3, "0"); const from = path.join(src, id + ".png");
  if ((i >= HEAVY && i < REST && i % 2) || (tall && i < HEAVY && i % 2) || !fs.existsSync(from)) { list.push(0); continue; }
  const png = execFileSync("ffmpeg", ["-v", "error", "-i", from, "-vf", G, "-f", "image2pipe", "-c:v", "png", "-compression_level", "1", "-"], { maxBuffer: 1 << 27 });
  const w = i < HEAVY || i >= REST ? FULL : FAST; const im = sharp(png).resize(w, null, { kernel: "lanczos3" });
  if (i < HEAVY) { const b = await im.webp({ quality: i === 0 ? 84 : 76, effort: 6, smartSubsample: true }).toBuffer(); fs.writeFileSync(path.join(out, id + ".webp"), b); main += b.length; list.push(1); }
  else {
    const b = await im.avif({ quality: i === LAST ? 60 : i >= REST ? 48 : 40, effort: 5 }).toBuffer(); fs.writeFileSync(path.join(out, id + ".avif"), b); main += b.length;
    const c = await sharp(png).resize(ALT).webp({ quality: 42, effort: 6 }).toBuffer(); fs.writeFileSync(path.join(out, "alt", id + ".webp"), c); alt += c.length; list.push(2);
  }
}
const f = path.join(here, "../../grain/sections/film/shipped.generated.json"); const all = fs.existsSync(f) ? JSON.parse(fs.readFileSync(f, "utf8")) : {}; all[set] = list.join(""); fs.writeFileSync(f, JSON.stringify(all) + "\n");
console.log(set, list.filter(Boolean).length, "frames", (main / 1e6).toFixed(1), "MB, fallback", (alt / 1e6).toFixed(1), "MB");
