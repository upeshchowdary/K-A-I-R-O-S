// node pack-morning.mjs RENDER_DIR : grades the morning field and the near row and writes them for the selling-day scene.
import path from "node:path"; import { fileURLToPath } from "node:url"; import sharp from "sharp";
const from = process.argv[2], to = path.join(path.dirname(fileURLToPath(import.meta.url)), "../../public/grain/market");
const say = (n, o) => console.log(n, o.width + "x" + o.height, Math.round(o.size / 1024) + " KB");
const field = sharp(await sharp(`${from}/morning.png`).modulate({ saturation: 1.32 }).linear([1.10, 1.09, 1.10], [-20, -19, -15]).png().toBuffer());
// a trace of film grain keeps the soft sky from breaking into blocks and bands
const grain = async (img, w, h) => img.composite([{ input: await sharp({ create: { width: w, height: h, channels: 3, noise: { type: "gaussian", mean: 128, sigma: 7 }, background: "#808080" } }).png().toBuffer(), blend: "soft-light" }]);
say("morning", await (await grain(field.clone(), 2560, 1280)).webp({ quality: 86, effort: 6, smartSubsample: true }).toFile(`${to}/morning.webp`)); say("morning-tall", await (await grain(sharp(await field.clone().extract({ left: 0, top: 0, width: 1100, height: 1280 }).resize(900).png().toBuffer()), 900, 1047)).webp({ quality: 84, effort: 6, smartSubsample: true }).toFile(`${to}/morning-tall.webp`));
const row = await sharp(`${from}/row.png`).extract({ left: 60, top: 90, width: 2400, height: 400 }).modulate({ brightness: 1.02, saturation: 1.3, hue: -8 }).png().toBuffer();
say("row", await sharp(row).resize(2000).webp({ quality: 66, alphaQuality: 72, effort: 6 }).toFile(`${to}/row.webp`));
// the standing crop on the Features page: the nearest row in front of the same field
const back = await sharp(await field.clone().extract({ left: 420, top: 220, width: 1590, height: 1060 }).resize(1600, 1067).png().toBuffer()).composite([{ input: await sharp(`${from}/row.png`).extract({ left: 60, top: 40, width: 1180, height: 560 }).resize(1900).modulate({ brightness: 1.02, saturation: 1.3, hue: -8 }).extract({ left: 120, top: 0, width: 1600, height: 787 }).png().toBuffer(), left: 0, top: 280 }]).png().toBuffer();
say("standing", await sharp(back).webp({ quality: 80, effort: 6, smartSubsample: true }).toFile(`${to}/standing.webp`));
