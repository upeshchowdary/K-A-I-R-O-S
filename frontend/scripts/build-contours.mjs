// Contours of the Krishna delta DEM (public/story/v2/delta-height.png) → components/story/v2/contours.generated.ts
import { createRequire } from "node:module";
import fs from "node:fs";
const { chromium } = createRequire(process.cwd() + "/package.json")("@playwright/test");
const b = await chromium.launch();
const p = await b.newPage();
const png = "data:image/png;base64," + fs.readFileSync("public/story/v2/delta-height.png").toString("base64");
const paths = await p.evaluate(async (src) => {
  const img = new Image(); img.src = src; await img.decode();
  const W = img.width, H = img.height, c = document.createElement("canvas"); c.width = W; c.height = H;
  const g = c.getContext("2d"); g.drawImage(img, 0, 0);
  const d = g.getImageData(0, 0, W, H).data;
  // light blur so the plain's sensor noise does not scribble
  const h = new Float32Array(W * H);
  for (let i = 0; i < W * H; i++) h[i] = d[i * 4] / 255;
  const bl = new Float32Array(W * H);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) { let s = 0, n = 0; for (let j = -2; j <= 2; j++) for (let i = -2; i <= 2; i++) { const xx = x + i, yy = y + j; if (xx < 0 || yy < 0 || xx >= W || yy >= H) continue; s += h[yy * W + xx]; n++; } bl[y * W + x] = s / n; }
  const at = (x, y) => bl[y * W + x];
  const out = [];
  for (const lv of [0.06, 0.1, 0.16, 0.24, 0.34, 0.46, 0.6, 0.75]) {
    const segs = [];
    for (let y = 0; y < H - 1; y++) for (let x = 0; x < W - 1; x++) {
      const a = at(x, y), bb = at(x + 1, y), cc = at(x + 1, y + 1), dd = at(x, y + 1);
      const k = (a > lv ? 8 : 0) | (bb > lv ? 4 : 0) | (cc > lv ? 2 : 0) | (dd > lv ? 1 : 0);
      if (k === 0 || k === 15) continue;
      const t = (p, q) => (lv - p) / (q - p);
      const T = [x + t(a, bb), y], R = [x + 1, y + t(bb, cc)], B = [x + t(dd, cc), y + 1], L = [x, y + t(a, dd)];
      const map = { 1: [L, B], 2: [B, R], 3: [L, R], 4: [T, R], 5: [L, T, B, R], 6: [T, B], 7: [L, T], 8: [L, T], 9: [T, B], 10: [T, R, L, B], 11: [T, R], 12: [L, R], 13: [B, R], 14: [L, B] }[k];
      for (let i = 0; i < map.length; i += 2) segs.push([map[i], map[i + 1]]);
    }
    // chain segments into polylines
    const key = (q) => q[0].toFixed(2) + "," + q[1].toFixed(2);
    const adj = new Map();
    segs.forEach((s, i) => { for (const e of [0, 1]) { const kk = key(s[e]); if (!adj.has(kk)) adj.set(kk, []); adj.get(kk).push(i); } });
    const used = new Uint8Array(segs.length);
    for (let i = 0; i < segs.length; i++) {
      if (used[i]) continue; used[i] = 1;
      const line = [segs[i][0], segs[i][1]];
      for (const dir of [1, 0]) {
        let cur = dir ? line[line.length - 1] : line[0];
        for (;;) {
          const next = (adj.get(key(cur)) || []).find((j) => !used[j]);
          if (next === undefined) break;
          used[next] = 1;
          const s = segs[next]; const o = key(s[0]) === key(cur) ? s[1] : s[0];
          if (dir) line.push(o); else line.unshift(o);
          cur = o;
        }
      }
      if (line.length < 14) continue;
      const pts = line.filter((_, i) => i % 3 === 0 || i === line.length - 1);
      out.push("M" + pts.map((q) => `${q[0].toFixed(1)} ${q[1].toFixed(1)}`).join("L"));
    }
  }
  return { W, H, out };
}, png);
fs.writeFileSync("components/story/v2/contours.generated.ts", `// Generated from public/story/v2/delta-height.png (Copernicus DEM GLO-30). Do not edit.\nexport const CONTOUR_VIEW = "0 0 ${paths.W} ${paths.H}";\nexport const CONTOURS: string[] = ${JSON.stringify(paths.out)};\n`);
console.log(paths.out.length, "paths", fs.statSync("components/story/v2/contours.generated.ts").size, "bytes");
await b.close();
