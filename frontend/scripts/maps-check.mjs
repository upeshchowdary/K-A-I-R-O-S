import { signedIn } from "./signed-in.mjs";
import { chromium } from "@playwright/test";
const B = "http://127.0.0.1:3500"; const O = process.argv[2];
const browser = signedIn(await chromium.launch({ args: ["--use-angle=swiftshader", "--enable-unsafe-swiftshader"] }));
const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
const page = await ctx.newPage();
const ext = new Set(); const errs = [];
page.on("request", (r) => { const u = new URL(r.url()); if (!["127.0.0.1", "localhost"].includes(u.hostname) && !u.protocol.startsWith("data") && !u.protocol.startsWith("blob")) ext.add(r.url()); });
page.on("pageerror", (e) => errs.push(e.message)); page.on("console", (m) => m.type() === "error" && errs.push(m.text()));
for (const [name, q] of [["field", "?mode=field&selected=fld-canal"], ["ndvi", "?mode=field&layer=ndvi&selected=fld-east"], ["markets", "?mode=markets&selected=mkt-guntur"], ["regional", "?mode=regional&selected=reg-upland"], ["fallback", "?mode=field&nowebgl=1&selected=fld-north"], ["invalid", "?mode=bogus&layer=zzz&selected=nope"]]) {
  await page.goto(`${B}/app/maps${q}`, { waitUntil: "networkidle" }); await page.locator(".map-canvas[data-loaded], .map-main svg").first().waitFor({ timeout: 15000 }).catch(() => {}); await page.waitForTimeout(900);
  const canvas = await page.locator(".maplibregl-canvas").count();
  console.log(name, "canvas=", canvas, "inspectorH2=", await page.locator(".map-inspector h2").first().textContent().catch(() => "-"));
  await page.screenshot({ path: `${O}/maps_${name}.png` });
}
// click-select on map: click a list item, then clear
await page.goto(`${B}/app/maps?mode=markets`, { waitUntil: "networkidle" }); await page.waitForTimeout(1000);
await page.getByRole("button", { name: /Tenali/ }).first().click(); await page.waitForTimeout(500);
console.log("url after list select:", page.url().split("?")[1]);
console.log("external requests:", [...ext]); console.log("errors:", errs.slice(0, 6));
await browser.close();
