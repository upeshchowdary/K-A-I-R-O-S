// Ambient occlusion (sky visibility) of the Krishna delta DEM for the plaster relief on /features.
// Horizon-based: for each pixel, 24 directions, the highest horizon within ~2 km at the model's ×5 relief.
// In: public/story/v2/delta-height.png (Copernicus DEM GLO-30, 5–247 m). Out: public/story/v2/delta-ao.webp.
// Run from frontend/: node scripts/build-relief-ao.mjs
import { createRequire } from "node:module";
import fs from "node:fs";
const { chromium } = createRequire(process.cwd() + "/package.json")("@playwright/test");
const b = await chromium.launch();
const p = await b.newPage();
const src = "data:image/png;base64," + fs.readFileSync("public/story/v2/delta-height.png").toString("base64");
const out = await p.evaluate(async (src) => {
  const img = new Image(); img.src = src; await img.decode();
  const W = img.width, H = img.height, c = document.createElement("canvas"); c.width = W; c.height = H;
  const g = c.getContext("2d"); g.drawImage(img, 0, 0);
  const px = g.getImageData(0, 0, W, H);
  const h = new Float32Array(W * H);
  for (let i = 0; i < W * H; i++) h[i] = px.data[i * 4] / 255;
  const VERT = (247 - 5) * 5, PX = 41; // metres per unit height (×5 relief), metres per pixel
  const DIRS = 24, R = 48;
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const h0 = h[y * W + x];
    let vis = 0;
    for (let k = 0; k < DIRS; k++) {
      const a = (k / DIRS) * Math.PI * 2, dx = Math.cos(a), dy = Math.sin(a);
      let mx = 0;
      for (let s = 1; s <= R; s += s < 8 ? 1 : 2) {
        const xx = Math.round(x + dx * s), yy = Math.round(y + dy * s);
        if (xx < 0 || yy < 0 || xx >= W || yy >= H) break;
        const t = ((h[yy * W + xx] - h0) * VERT) / (s * PX);
        if (t > mx) mx = t;
      }
      vis += 1 - Math.sin(Math.atan(mx));
    }
    const v = Math.round(255 * Math.pow(vis / DIRS, 1.4));
    const i = (y * W + x) * 4;
    px.data[i] = px.data[i + 1] = px.data[i + 2] = v; px.data[i + 3] = 255;
  }
  g.putImageData(px, 0, 0);
  return c.toDataURL("image/webp", 0.92);
}, src);
fs.writeFileSync("public/story/v2/delta-ao.webp", Buffer.from(out.split(",")[1], "base64"));
console.log("delta-ao.webp", fs.statSync("public/story/v2/delta-ao.webp").size, "bytes");
await b.close();
