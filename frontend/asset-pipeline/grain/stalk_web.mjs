// node stalk_web.mjs RENDER.png... : cuts each render into three culms, trims them and writes public/grain/market/stalk-N.webp plus their sizes.
import sharp from "sharp"; import fs from "node:fs"; import path from "node:path"; import { fileURLToPath } from "node:url";
const here = path.dirname(fileURLToPath(import.meta.url)); const out = path.join(here, "../../public/grain/market"); fs.mkdirSync(out, { recursive: true });
const FRAME = 124, SOIL = 0.135; const made = []; let n = 0;
for (const f of process.argv.slice(2)) {
  const m = await sharp(f).metadata(); const w = m.width, h = m.height, cm = h / FRAME;                                   // pixels a centimetre
  for (const cx of [-37, 0, 37]) {
    const x = Math.round(w / 2 + cx * cm); const left = Math.max(0, x - Math.round(4 * cm)), width = Math.min(w, x + Math.round(25.5 * cm)) - left; const bottom = Math.round(h * (1 - SOIL) - 3 * cm);
    const { data, info } = await sharp(f).extract({ left, top: 0, width, height: bottom }).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
    let top = 0, tip = 0; find: for (; top < info.height; top++) { let s = 0; for (let i = Math.round(6 * cm); i < info.width; i++) if (data[(top * info.width + i) * 4 + 3] > 120 && ++s > 5) { tip = i; break find; } }
    const H = info.height - top; const buf = await sharp(data, { raw: info }).extract({ left: 0, top, width: info.width, height: H }).resize({ height: Math.round(H * 0.8) }).webp({ quality: 82, alphaQuality: 88, effort: 6 }).toBuffer({ resolveWithObject: true });
    fs.writeFileSync(path.join(out, `stalk-${n}.webp`), buf.data); made.push({ w: buf.info.width, h: buf.info.height, tip: +(tip / info.width).toFixed(3), cm: +(info.width / cm).toFixed(2) }); n++;
  }
}
fs.writeFileSync(path.join(here, "../../grain/sections/market/stalks.generated.ts"), `/** Written by asset-pipeline/grain/stalk_web.mjs: size of each cut-out and where the top of its ear is across its width; cm is its real width. */\nexport const STALKS = ${JSON.stringify(made)};\n`);
console.log(n, "stalks", JSON.stringify(made));
