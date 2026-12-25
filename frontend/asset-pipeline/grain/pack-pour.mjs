// node pack-pour.mjs pour|leaf|dawn wide|tall SRC_DIR : writes the paddy film (17 landing frames i7-i23, then 0-63), the fall to the leaf (0-29)
// or the closing dawn (0-23, with its still).
import fs from "node:fs"; import path from "node:path"; import { fileURLToPath } from "node:url"; import sharp from "sharp";
const [kind, set, src] = process.argv.slice(2); const tall = set === "tall"; const out = path.join(path.dirname(fileURLToPath(import.meta.url)), "../../public/grain", kind, set); fs.mkdirSync(path.join(out, "alt"), { recursive: true });
const list = kind === "pour" ? [...Array.from({ length: 17 }, (_, i) => `i${String(i + 7).padStart(3, "0")}`), ...Array.from({ length: 64 }, (_, i) => String(i).padStart(3, "0"))] : Array.from({ length: kind === "dawn" ? 24 : 30 }, (_, i) => String(i).padStart(3, "0"));
const FULL = tall ? 864 : 1920, FAST = tall ? 720 : 1600; let a = 0, b = 0, n = 0;
for (const [i, id] of list.entries()) {
  const f = path.join(src, id + ".png"); if (!fs.existsSync(f)) continue; const k = kind === "pour" ? i - 17 : i; const rest = kind === "pour" ? k === 0 || k >= 58 : kind === "dawn" || i >= 27, busy = kind === "pour" ? k > 12 && k < 58 : kind === "leaf" && i < 27; n++;
  const m = await sharp(f).resize(rest || k < 0 ? FULL : FAST).avif({ quality: rest ? 58 : busy ? 42 : 52, effort: 5, chromaSubsampling: busy ? "4:2:0" : "4:4:4" }).toFile(path.join(out, String(i).padStart(3, "0") + ".avif")); const w = await sharp(f).resize(tall ? 540 : 1200).webp({ quality: 48, effort: 6 }).toFile(path.join(out, "alt", String(i).padStart(3, "0") + ".webp")); a += m.size; b += w.size;
}
console.log(kind, set, n, "of", list.length, "frames", (a / 1e6).toFixed(2), "MB, fallback", (b / 1e6).toFixed(2), "MB");
if (kind === "dawn") { const f = path.join(src, "016.png"); if (fs.existsSync(f)) await sharp(f).webp({ quality: 84, effort: 6, smartSubsample: true }).toFile(path.join(out, `../${set}.webp`)); }
