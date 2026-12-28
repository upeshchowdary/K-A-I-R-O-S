// Crawl every concrete route from lib/route-map.ts; report HTTP status, console errors and "not found" pages.
// Usage: node scripts/crawl.mjs [prefix-without-leading-slash]   (Git Bash rewrites leading "/" args)
import { signedIn } from "./signed-in.mjs";
import { chromium } from "@playwright/test";
import fs from "node:fs";
const src = fs.readFileSync("lib/route-map.ts", "utf8");
const paths = new Set();
for (const line of src.split("\n")) {
  const pm = /path: "([^"]+)"/.exec(line);
  if (!pm) continue;
  const sm = /seeded: \[([^\]]+)\]/.exec(line);
  if (sm) for (const s of sm[1].matchAll(/"([^"]+)"/g)) paths.add(s[1]);
  else if (!pm[1].includes(":")) paths.add(pm[1]);
}
const only = process.argv[2] ? "/" + process.argv[2] : "";
const list = [...paths].filter((p) => !only || p.startsWith(only));
const b = signedIn(await chromium.launch());
const page = await (await b.newContext({ viewport: { width: 1280, height: 800 } })).newPage();
const errs = [];
let cur = "";
page.on("pageerror", (e) => errs.push(`${cur} pageerror ${e.message.slice(0, 160)}`));
page.on("console", (m) => { if (m.type() === "error") errs.push(`${cur} console ${m.text().slice(0, 160)}`); });
let bad = 0;
for (const p of list) {
  cur = p;
  const r = await page.goto("http://127.0.0.1:3500" + p, { waitUntil: "networkidle" });
  const h1 = await page.locator("h1").first().textContent().catch(() => "");
  if (!r || r.status() >= 400 || /could not be found|does not exist/i.test(h1 ?? "")) { bad++; console.log("BAD", r?.status(), p, h1); }
}
console.log(`routes=${list.length} bad=${bad} errors=${errs.length}`);
console.log(errs.slice(0, 12).join("\n"));
await b.close();
