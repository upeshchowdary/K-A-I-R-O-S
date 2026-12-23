// node pack-look.mjs wide|tall PLATE.png MASK.png : what the phone in Leaf.tsx reads. Red: a visible blast lesion, green: a visible blade.
// The mask (canopy.py --mask) knows every lesion exactly, also on blades lost in the shade; the plate says which of them can be seen.
import path from "node:path"; import { fileURLToPath } from "node:url"; import sharp from "sharp";
const [set, plate, mask] = process.argv.slice(2); const raw = (f, w, h) => sharp(f, { limitInputPixels: false }).resize(w, h, { fit: "fill" }).removeAlpha().raw().toBuffer();
const m = await sharp(mask).metadata(), w = m.width, h = m.height; const [p, q] = await Promise.all([raw(plate, w, h), raw(mask, w, h)]); const o = Buffer.alloc(w * h * 3);
for (let i = 0; i < w * h * 3; i += 3) { const seen = Math.max(p[i], p[i + 1]); o[i] = q[i] > 175 && q[i + 1] > 128 && seen > 76 ? 255 : 0; o[i + 1] = q[i + 1] > 128 && seen > 60 ? 255 : 0; }
const out = path.join(path.dirname(fileURLToPath(import.meta.url)), `../../public/grain/leaf/look-${set}.png`); const i = await sharp(o, { raw: { width: w, height: h, channels: 3 } }).png({ palette: true, colours: 4, dither: 0 }).toFile(out); console.log(set, w + "x" + h, Math.round(i.size / 1024) + " KB");
