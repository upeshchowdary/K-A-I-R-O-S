// Rasterize the fictional ch07 label to a texture and export OCR-box UVs from the real DOM layout.
// Usage (from frontend/): node asset-pipeline/cinema/scripts/render_label.mjs [outDir] [widthPx=8192]
// Output: label_<w>.png (sRGB) + label_boxes.json { field: {u0,v0,u1,v1} } with v up (Blender UV convention).
import { chromium } from "@playwright/test";
import fs from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";

const here = import.meta.dirname;
const out = path.resolve(process.argv[2] ?? path.join(here, "../../../../artifacts/frontend/cinema/assets/label"));
const widthPx = Number(process.argv[3] ?? 8192);
fs.mkdirSync(out, { recursive: true });
const html = path.resolve(here, "../assets/label/label.html");
const browser = await chromium.launch();
const scale = widthPx / 2400;
const page = await browser.newPage({ viewport: { width: 2400, height: 1000 }, deviceScaleFactor: scale });
await page.goto(pathToFileURL(html).href);
await page.evaluate(() => document.fonts.ready);
const fontsOk = await page.evaluate(() => [...document.fonts].filter((f) => f.status === "loaded").map((f) => f.family));
const boxes = await page.evaluate(() => {
  const L = document.getElementById("label").getBoundingClientRect();
  const pick = { product: "#product", product_te: "#product-te", pack: "#pack .v", lot: "#lot .v" };
  return Object.fromEntries(Object.entries(pick).map(([k, sel]) => {
    const r = document.querySelector(sel).getBoundingClientRect();
    return [k, { u0: r.left / L.width, v0: 1 - r.bottom / L.height, u1: r.right / L.width, v1: 1 - r.top / L.height }];
  }));
});
const file = path.join(out, `label_${widthPx}.png`);
await page.locator("#label").screenshot({ path: file });
await browser.close();
fs.writeFileSync(path.join(out, "label_boxes.json"), JSON.stringify({ source: "SAMPLE_DOCS[doc-ins-500]", labelMm: [240, 100], widthPx, boxes }, null, 1));
console.log(`label ${file} fonts=${JSON.stringify(fontsOk)} boxes=${Object.keys(boxes).join(",")}`);
