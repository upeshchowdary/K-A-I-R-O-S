// node pack-crops.mjs tomato|chilli wide|tall SRC_DIR [--stills] : writes the web sequence of one crop film.
// Dark, soft pictures compress well; colour is kept at full resolution (4:4:4) or the reds would smear.
import fs from "node:fs"; import path from "node:path"; import { fileURLToPath } from "node:url"; import sharp from "sharp";
const [film, set, src, ...flags] = process.argv.slice(2); const tall = set === "tall"; const root = path.join(path.dirname(fileURLToPath(import.meta.url)), "../.."); const out = path.join(root, "public/grain/crops", film, set); fs.mkdirSync(path.join(out, "alt"), { recursive: true });
const N = 64, FULL = tall ? 864 : 1920, FAST = tall ? 720 : 1600, ALT = tall ? 540 : 1200; const rest = (i) => (film === "tomato" ? i >= 27 && i <= 39 : (i >= 30 && i <= 38) || i >= 59);   // frames people read over
let a = 0, b = 0, list = "";
for (let i = 0; i < N; i++) {
  const id = String(i).padStart(3, "0"), f = path.join(src, id + ".png"); if (!fs.existsSync(f)) { list += "0"; continue; } const im = sharp(f);
  const m = await im.clone().resize({ width: rest(i) ? FULL : FAST, withoutEnlargement: true }).avif({ quality: rest(i) ? 60 : 50, effort: 5, chromaSubsampling: "4:4:4" }).toFile(path.join(out, id + ".avif")); const w = await im.clone().resize({ width: ALT, withoutEnlargement: true }).webp({ quality: 62, effort: 6, smartSubsample: true }).toFile(path.join(out, "alt", id + ".webp")); a += m.size; b += w.size; list += "1";
}
const j = path.join(root, "grain/sections/crops/shipped.generated.json"); const all = JSON.parse(fs.readFileSync(j, "utf8")); all[film][set] = list; fs.writeFileSync(j, JSON.stringify(all) + "\n");
if (flags.includes("--stills")) { const s = film === "tomato" ? "034" : "049"; await sharp(path.join(src, s + ".png")).webp({ quality: 84, effort: 6 }).toFile(path.join(root, "public/grain/crops", `${film}-${set}.webp`)); }
console.log(film, set, [...list].filter((c) => c === "1").length, "frames", (a / 1e6).toFixed(2), "MB, fallback", (b / 1e6).toFixed(2), "MB");
