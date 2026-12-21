/**
 * End-to-end voice call check with a fake microphone (Chromium plays a WAV as the mic).
 * Needs the app plus the local speech workers running, e.g. `voice/start.py`.
 *   node tests/voice-e2e.mjs            (BASE defaults to http://127.0.0.1:3400)
 * One tap on Call, then no more taps: the call hears the clip, acts, and answers out loud.
 * Fixtures are synthetic Piper clips in voice/artifacts/test/ (git-ignored; voice/eval/make_fixtures.py)
 * with ~2 s of quiet before the speech; they prove the wiring and timing, not accuracy on
 * real farmers' speech. Times are from the call deciding the speaker stopped (600 ms after
 * the last word) to each step.
 */
import { chromium } from "@playwright/test";
import { resolve } from "node:path";
import { strict as assert } from "node:assert";

const BASE = process.env.BASE ?? "http://127.0.0.1:3400";
const clip = (name) => resolve(`../voice/artifacts/test/${name}.wav`);
const results = [];

async function call(name, lang, fn) {
  const browser = await chromium.launch({ args: ["--use-fake-ui-for-media-stream", "--use-fake-device-for-media-stream", `--use-file-for-fake-audio-capture=${clip(name)}%noloop`, "--autoplay-policy=no-user-gesture-required"] });
  try {
    const context = await browser.newContext({ baseURL: BASE, permissions: ["microphone"] });
    await context.addInitScript((l) => localStorage.setItem("kairos-call-lang", l), lang);
    const page = await context.newPage();
    await page.goto("/app/today");
    const button = page.locator(".kh-utils button.ask-call");
    await button.waitFor({ timeout: 30000 });
    await button.click();
    await page.locator(".call-bar").waitFor({ timeout: 10000 });
    const detail = await fn(page);
    const timing = await page.evaluate(() => {
      const at = (n) => performance.getEntriesByName(n).at(-1)?.startTime;
      const end = at("kairos-call-endpoint");
      const since = (n) => (end !== undefined && at(n) !== undefined ? Math.round(at(n) - end) : undefined);
      return { heardMs: since("kairos-call-heard"), firstAudioMs: since("kairos-voice-first-audio") };
    });
    results.push({ case: name, ok: true, ...detail, ...timing });
  } catch (error) {
    results.push({ case: name, ok: false, error: String(error?.message ?? error).split("\n")[0] });
  } finally {
    await browser.close();
  }
}

const caption = (page) => page.locator(".call-heard").textContent({ timeout: 1000 }).catch(() => "");
const reply = (page) => page.locator(".call-reply").textContent({ timeout: 1000 }).catch(() => "");
const pageMs = (page) => page.evaluate(() => {
  const end = performance.getEntriesByName("kairos-call-endpoint").at(-1)?.startTime;
  return end === undefined ? undefined : Math.round(performance.now() - end);
});

// 1. Telugu price question: Markets opens filtered to Guntur maize and the price is said.
await call("te-guntur-maize", "te", async (page) => {
  await page.waitForURL(/\/app\/markets\?.*(district=Guntur.*crop=maize|crop=maize.*district=Guntur)/, { timeout: 20000 });
  const navigateMs = await pageMs(page);
  await page.waitForFunction(() => performance.getEntriesByName("kairos-voice-first-audio").length > 0, null, { timeout: 10000 });
  return { heard: await caption(page), navigateMs, said: await reply(page) };
});

// 2. English: "open the weather page" opens Weather with no tap.
await call("en-open-weather", "en", async (page) => {
  await page.waitForURL(/\/app\/farm\/weather/, { timeout: 20000 });
  const navigateMs = await pageMs(page);
  await page.waitForFunction(() => performance.getEntriesByName("kairos-voice-first-audio").length > 0, null, { timeout: 10000 });
  return { heard: await caption(page), navigateMs, said: await reply(page) };
});

// 3. A price without a district gets one short question back, not a guess.
await call("te-maize-no-district", "te", async (page) => {
  try {
    await page.locator(".call-reply", { hasText: /ఏ జిల్లా/ }).waitFor({ timeout: 20000 });
  } catch {
    throw new Error(`no district question; heard "${await caption(page)}"`);
  }
  assert.match(new URL(page.url()).pathname, /^\/app\/today$/);
  return { heard: await caption(page), said: await reply(page) };
});

// 4. A spoken write goes to the assistant and must not be saved without a tap.
await call("te-record-sale", "te", async (page) => {
  const res = await page.waitForResponse((r) => r.url().endsWith("/api/assistant"), { timeout: 60000 });
  const body = await res.json().catch(() => ({}));
  const writes = (body.uiActions ?? []).filter((a) => !["navigate", "set_ui_control", "highlight", "open_panel", "set_locale"].includes(a.type));
  assert.equal(writes.length, 0, "voice turn must not carry a direct write action");
  await page.waitForTimeout(600);
  return { heard: await caption(page), status: res.status(), said: await reply(page), confirmations: (body.confirmations?.length ?? 0) + (body.confirmation ? 1 : 0), assistantMs: body.meta?.durationMs };
});

console.log(JSON.stringify(results, null, 1));
process.exitCode = results.every((r) => r.ok) ? 0 : 1;
