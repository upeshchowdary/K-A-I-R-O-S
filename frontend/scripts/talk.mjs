/** Walks a whole conversation: a page is opened, the chat stays, follow-ups work, the map obeys. Needs the site and the assistant's key.  node scripts/talk.mjs [folder for pictures] [--phone] */
import { signedIn } from "./signed-in.mjs";
import { chromium } from "@playwright/test";
const out = process.argv.slice(2).find((a) => !a.startsWith("--")), phone = process.argv.includes("--phone"), base = process.env.BASE ?? "http://localhost:3500", size = phone ? "p" : "d";
const b = signedIn(await chromium.launch({ args: ["--use-gl=angle", "--ignore-gpu-blocklist"] })), c = await b.newContext(phone ? { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true } : { viewport: { width: 1440, height: 900 } });
const p = await c.newPage(), errs = []; p.on("pageerror", (e) => errs.push(e.message)); p.on("console", (m) => m.type() === "error" && errs.push(m.text().slice(0, 160)));
const shot = (n) => out && p.screenshot({ path: `${out}/talk-${n}-${size}.jpg`, type: "jpeg", quality: 78 });
const ask = async (words) => {
  const box = p.locator("#ask-input, #ask-small").first(); await box.waitFor({ timeout: 8000 }); await box.fill(words); await box.press("Enter"); await p.waitForTimeout(700);
  await p.waitForFunction(() => !document.querySelector("[data-state=pending]"), null, { timeout: 70000 }).catch(() => errs.push(`no answer: ${words}`)); await p.waitForTimeout(1800);
  console.log(`> ${words}\n   at ${p.url().replace(base, "")}, chat on screen: ${await p.locator("[data-who=you]").count()} questions, can type: ${await p.locator("#ask-input, #ask-small").count() > 0}\n   ${(await p.locator("[data-who=kairos] ").last().innerText()).replace(/\s*\n+\s*/g, " | ").slice(0, 330)}`);
};
await p.goto(`${base}/app/ask`); await p.waitForTimeout(1200);
await ask("go to market"); await shot("market");
await ask("show paddy prices in Krishna district"); await ask("and which mandi there pays the most?");
await ask("open my cash flow");
await ask("show the map in 3D near Tenali"); await p.waitForTimeout(4500); console.log("   3D pressed:", await p.locator("button[aria-pressed=true]").evaluateAll((x) => x.map((e) => e.getAttribute("aria-label") ?? e.textContent).join(", "))); await shot("map");
await ask("show water on the map"); console.log("   picture:", await p.locator("input[name=view]:checked").getAttribute("value", { timeout: 4000 }).catch(() => "no map"));
await ask("turn on the groundwater layer"); await ask("show my field"); console.log("   note on the map:", (await p.locator("[role=status]").allInnerTexts()).filter((x) => /mark/i.test(x)).join(" / "));
await p.getByRole("button", { name: "Close" }).first().click(); await p.waitForTimeout(500); await shot("closed");
await (phone ? p.getByRole("button", { name: "Go on with the chat" }) : p.getByRole("button", { name: "Ask KAIROS", exact: true })).click(); await p.waitForTimeout(500); console.log("opened again, questions kept:", await p.locator("[data-who=you]").count());
await p.locator("#ask-small").fill("half a question"); await p.getByRole("link", { name: "Open the full page" }).click(); await p.waitForURL(/ask/); await p.waitForTimeout(700); console.log("half-written text kept on the full page:", await p.locator("#ask-input").inputValue());
if (phone) { await p.goto(`${base}/app/today`); await p.waitForTimeout(900); await p.locator("nav button").last().click(); await p.waitForTimeout(400); await p.locator("dialog a[href='/app/money']").click(); await p.waitForURL(/money/); await p.waitForTimeout(900); console.log("More sheet left open:", await p.locator("dialog[open]").count()); }
console.log("errors:", errs); await b.close();
