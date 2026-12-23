// node pack-film.mjs SRC_DIR OUT_DIR WIDTH QUALITY : grades the rendered frames and writes the web sequence plus the first and last stills.
import fs from "node:fs"; import path from "node:path"; import { execFileSync } from "node:child_process";
const [src, out, w, q, force] = process.argv.slice(2); // "force" re-encodes after a change of grade fs.mkdirSync(out, { recursive: true });
// One grade for the whole film: a touch of warmth in the shadows (the sky fill turns gold husks olive) and deeper blue for the type.
const G = `colorbalance=rs=.035:gs=.004:bs=-.03:rm=.02:bm=-.015,eq=contrast=1.06:saturation=1.10:gamma=.86,scale=${w}:-2:flags=lanczos`;
let bytes = 0, n = 0;
for (const f of fs.readdirSync(src).filter((f) => /^\d{3}\.png$/.test(f)).sort()) {
  const to = path.join(out, f.replace(".png", ".webp")); const from = path.join(src, f);
  if (force || !fs.existsSync(to) || fs.statSync(to).mtimeMs < fs.statSync(from).mtimeMs) execFileSync("ffmpeg", ["-v", "error", "-y", "-i", from, "-vf", G, "-c:v", "libwebp", "-quality", q, "-compression_level", "6", "-preset", "photo", to]);
  bytes += fs.statSync(to).size; n++;
}
console.log(n, "frames", (bytes / 1e6).toFixed(1), "MB");
