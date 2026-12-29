// node scripts/board-shots.mjs [BASE] : photographs the farm pages, without their menu, for the overview's question board (grain/sections/board). Run it again when a page changes its look.
import { signedIn } from "./signed-in.mjs";
import { chromium } from "@playwright/test"; import sharp from "sharp"; import fs from "node:fs";
const base = process.argv[2] ?? "http://localhost:3500", only = process.argv[3]?.split(","), to = "public/grain/board"; fs.mkdirSync(to, { recursive: true });
const PAGES = { today: "today", weather: "farm/weather", maps: "maps", eye: "eye", markets: "markets", scenarios: "farm/scenarios", grow: "farm/grow", schemes: "schemes", inputs: "inputs", ask: "ask", actions: "actions", money: "money", system: "system" };
const b = signedIn(await chromium.launch({ channel: "chromium", args: ["--use-angle=d3d11", "--enable-gpu", "--ignore-gpu-blocklist"] })), c = await b.newContext({ viewport: { width: 1360, height: 900 }, deviceScaleFactor: 1.5 }), p = await c.newPage();
for (const [name, path] of Object.entries(PAGES)) {
  if (only && !only.includes(name)) continue;
  await p.goto(`${base}/app/${path}`, { waitUntil: "load", timeout: 120000 }); await p.addStyleTag({ content: "nextjs-portal{display:none!important}" }); await p.waitForTimeout(name === "maps" ? 14000 : 7000);
  const o = await sharp(await p.screenshot({ clip: { x: 244, y: 63, width: 1116, height: 837 } })).resize(1400).webp({ quality: 80, effort: 6, smartSubsample: true }).toFile(`${to}/${name}.webp`); console.log(name, Math.round(o.size / 1024) + " KB");
}
await b.close();
