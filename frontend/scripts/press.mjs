/**
 * Presses every button on a page, one after another, and says what broke: node scripts/turn.mjs node scripts/press.mjs [--phone] app/a app/b ...
 * A press that opens a sheet is closed again with Escape; a press that leaves the page comes back. Nothing is published or sent: the app keeps what it saves in this throw-away browser.
 */
import { signedIn } from "./signed-in.mjs";
import { chromium, devices } from "@playwright/test"; const a = process.argv.slice(2), phone = a.includes("--phone"), paths = a.filter((x) => !x.startsWith("--")); const skip = /call|voice|record|take a photo|photograph|where i stand|show where i am|locate|listen|share/i;
const b = signedIn(await chromium.launch({ headless: true, args: ["--enable-gpu", "--use-angle=d3d11"] })); let bad = 0;
for (const path of paths) { const c = await b.newContext(phone ? { ...devices["Pixel 7"], viewport: { width: 390, height: 844 } } : { viewport: { width: 1440, height: 900 } }); const p = await c.newPage(); p.setDefaultTimeout(2500); let last = "opening"; const errs = [];
  p.on("pageerror", (e) => errs.push(`${last}: ${String(e).split("\n")[0].slice(0, 160)}`)); p.on("console", (m) => { if (m.type() === "error" && !/502|503|429|Failed to load resource/.test(m.text())) errs.push(`${last}: ${m.text().split("\n")[0].slice(0, 200)}`); }); p.on("dialog", (d) => d.dismiss());
  await p.goto(`http://localhost:3500/${path}`, { timeout: 120000 }); await p.waitForTimeout(3000); const url = p.url(); let pressed = 0, dead = [], stuck = [];
  const names = await p.locator("main button:visible").evaluateAll((els) => els.map((e) => (e.getAttribute("aria-label") || e.textContent || "").trim().slice(0, 40)));
  for (let i = 0; i < Math.min(names.length, 45); i++) { const btn = p.locator("main button:visible").nth(i); if (!(await btn.count())) break; const name = await btn.evaluate((e) => (e.getAttribute("aria-label") || e.textContent || "").trim().slice(0, 40)).catch(() => ""); if (!name || skip.test(name) || !(await btn.isEnabled().catch(() => false))) continue; last = name;
    const before = await p.evaluate(() => document.body.innerHTML.length + document.querySelectorAll("[aria-pressed=true],[aria-expanded=true],:checked").length * 7 + scrollY).catch(() => 0);
    try { await btn.click({ timeout: 2500 }); pressed++; } catch { stuck.push(name); continue; } await p.waitForTimeout(260);
    if (p.url() !== url) { await p.goto(url, { timeout: 60000 }); await p.waitForTimeout(1500); continue; } const after = await p.evaluate(() => document.body.innerHTML.length + document.querySelectorAll("[aria-pressed=true],[aria-expanded=true],:checked").length * 7 + scrollY).catch(() => 1); if (after === before) dead.push(name);
    for (let k = 0; k < 2 && (await p.locator("dialog[open]").count()); k++) { await p.keyboard.press("Escape"); await p.waitForTimeout(330); } if (await p.locator("dialog[open]").count()) { errs.push(`${name}: the sheet did not close`); await p.goto(url); await p.waitForTimeout(1500); } }
  const u = [...new Set(errs)]; bad += u.length; console.log(`${path}${phone ? " (phone)" : ""}: ${pressed} pressed of ${names.length}${u.length ? "\n   ERR " + u.slice(0, 4).join("\n   ERR ") : ", no errors"}${dead.length ? "\n   nothing seemed to happen: " + [...new Set(dead)].slice(0, 6).join("; ") : ""}${stuck.length ? "\n   could not be pressed: " + [...new Set(stuck)].slice(0, 5).join("; ") : ""}`); await c.close(); }
await b.close(); process.exit(bad ? 1 : 0);
