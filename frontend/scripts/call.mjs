/** Makes real calls with recorded speech as the microphone. Needs the site and both speech programs.  node scripts/call.mjs <folder with wav files> [folder for pictures] [--phone] [--only=name] */
import { signedIn } from "./signed-in.mjs";
import { chromium } from "@playwright/test";
import { resolve } from "node:path";
const [clips, out] = process.argv.slice(2).filter((a) => !a.startsWith("--")), phone = process.argv.includes("--phone"), only = process.argv.find((a) => a.startsWith("--only="))?.slice(7), base = process.env.BASE ?? "http://localhost:3500";
for (const [name, lang, want] of [["en-open-weather", "en", /farm\/weather/], ["te-guntur-maize", "te", /markets/], ["te-record-sale", "te", null]].filter((x) => !only || x[0] === only)) {
  const b = signedIn(await chromium.launch({ args: ["--use-fake-ui-for-media-stream", "--use-fake-device-for-media-stream", `--use-file-for-fake-audio-capture=${resolve(clips, name + ".wav")}%noloop`, "--autoplay-policy=no-user-gesture-required"] }));
  const c = await b.newContext({ permissions: ["microphone"], ...(phone ? { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true } : { viewport: { width: 1440, height: 900 } }) }); await c.addInitScript((l) => localStorage.setItem("kairos-call-lang", l), lang);
  const p = await c.newPage(), errs = []; p.on("pageerror", (e) => errs.push(e.message)); p.on("console", (m) => m.type() === "error" && errs.push(m.text().slice(0, 200)));
  await p.goto(`${base}/app/today`); const btn = p.locator("header button[aria-label*='all' i]").first(); await btn.waitFor({ timeout: 15000 }); await btn.click();
  const bar = p.locator("section[data-status]"); await bar.waitFor({ timeout: 10000 }); if (want) await p.waitForURL(want, { timeout: 30000 }).catch(() => errs.push("page did not open"));
  await p.waitForFunction(() => { const at = (n) => performance.getEntriesByName(n).at(-1)?.startTime ?? 0, end = at("kairos-call-endpoint"); return end > 0 && at("kairos-voice-first-audio") > end; }, null, { timeout: 30000 }).catch(() => errs.push("nothing was spoken")); await p.waitForTimeout(700);
  const t = await p.evaluate(() => { const at = (n) => performance.getEntriesByName(n).at(-1)?.startTime, end = at("kairos-call-endpoint"); return { heardMs: Math.round((at("kairos-call-heard") ?? NaN) - end), spokeMs: Math.round(at("kairos-voice-first-audio") - end) }; });
  console.log(name, JSON.stringify({ url: p.url().replace(base, ""), ...t, bar: (await bar.innerText()).replace(/\n+/g, " | ").slice(0, 330), errs })); if (out) await p.screenshot({ path: `${out}/call-${name}.jpg`, type: "jpeg", quality: 80 });
  await b.close();
}
