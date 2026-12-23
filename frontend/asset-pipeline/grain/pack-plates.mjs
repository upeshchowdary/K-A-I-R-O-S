// node pack-plates.mjs KEY=SRC.png... : grades single renders like the film and writes them where the scenes expect them.
import fs from "node:fs"; import path from "node:path"; import { execFileSync } from "node:child_process"; import { fileURLToPath } from "node:url"; import sharp from "sharp";
const pub = path.join(path.dirname(fileURLToPath(import.meta.url)), "../../public/grain"); const G = "colorbalance=rs=.035:gs=.004:bs=-.03:rm=.02:bm=-.015,eq=contrast=1.06:saturation=1.10:gamma=.86";
const TO = { sheet: ["ledger/sheet.webp", 2560, 74], "sheet-tall": ["ledger/sheet-tall.webp", 1080, 72], heap: ["winnow/heap.webp", 3200, 78], "evening-wide": ["close/evening-wide.webp", 2560, 82], "evening-tall": ["close/evening-tall.webp", 1080, 80] };
for (const a of process.argv.slice(2)) {
  const [k, src] = a.split("="); const [to, w, q] = TO[k]; const f = path.join(pub, to); fs.mkdirSync(path.dirname(f), { recursive: true });
  const plain = k !== "heap"; // the evening pictures are lit and graded in the render itself
  const png = plain ? src : execFileSync("ffmpeg", ["-v", "error", "-i", src, "-filter_complex", k === "heap" ? `[0]format=rgba,split[c][m];[m]alphaextract[a];[c]${G},format=rgb24[g];[g][a]alphamerge` : `[0]${G}`, "-f", "image2pipe", "-c:v", "png", "-"], { maxBuffer: 1 << 28 });
  const i = await sharp(png).resize(w).webp({ quality: q, alphaQuality: 90, effort: 6, smartSubsample: true }).toFile(f); console.log(to, i.width + "x" + i.height, Math.round(i.size / 1024) + " KB");
}
