/**
 * End-to-end voice check with a fake microphone (Chromium plays a WAV as the mic).
 * Needs the app plus the local speech workers running, e.g. `voice/start.py`.
 *   node tests/voice-e2e.mjs            (BASE defaults to http://127.0.0.1:3400)
 * Fixtures start with 2 s of silence because Chrome's fake mic drops about the first second.
 * Fixtures are synthetic Piper clips in voice/artifacts/test/ (git-ignored); they prove
 * the wiring, not accuracy on real farmers' speech.
 */
import { chromium } from "@playwright/test";
import { resolve } from "node:path";
import { strict as assert } from "node:assert";

const BASE = process.env.BASE ?? "http://127.0.0.1:3400";
const clip = (name) => resolve(`../voice/artifacts/test/${name}.wav`);
const results = [];

async function withMic(name, fn) {
  const browser = await chromium.launch({ args: ["--use-fake-ui-for-media-stream", "--use-fake-device-for-media-stream", `--use-file-for-fake-audio-capture=${clip(name)}%noloop`, "--autoplay-policy=no-user-gesture-required"] });
  const started = performance.now();
  try {
    const context = await browser.newContext({ baseURL: BASE, permissions: ["microphone"] });
    const page = await context.newPage();
    await page.goto("/app/ask");
    await page.getByRole("button", { name: "Speak", exact: true }).waitFor({ timeout: 30000 });
    const detail = await fn(page);
    results.push({ case: name, ok: true, ms: Math.round(performance.now() - started), ...detail });
  } catch (error) {
    results.push({ case: name, ok: false, error: String(error?.message ?? error).split("\n")[0] });
  } finally {
    await browser.close();
  }
}

const pick = (page, label) => page.locator(".voice-seg label", { hasText: label }).click();

// 1. Telugu question, checked by the user, then run: Markets opens filtered and the reply is Telugu.
await withMic("te-guntur-maize", async (page) => {
  await pick(page, "తెలుగు");
  await page.getByRole("button", { name: "Speak", exact: true }).click();
  await page.waitForTimeout(5600);
  const stop = performance.now();
  await page.getByRole("button", { name: "Done", exact: true }).click();
  const review = page.getByRole("textbox", { name: "Check what I heard" });
  await review.waitFor({ timeout: 30000 });
  const transcriptMs = Math.round(performance.now() - stop);
  const heard = await review.inputValue();
  assert.ok(heard.length > 4, "empty transcript");
  const go = performance.now();
  await page.getByRole("button", { name: "Go", exact: true }).click();
  await page.waitForURL(/\/app\/markets\?.*district=Guntur.*crop=maize|\/app\/markets\?.*crop=maize.*district=Guntur/, { timeout: 15000 });
  const routeMs = Math.round(performance.now() - go);
  return { heard, transcriptMs, routeMs, url: new URL(page.url()).search };
});

// 2. Hands-free English: no Go tap, the clear request runs by itself after the pause.
await withMic("en-open-weather", async (page) => {
  await pick(page, "English");
  await page.getByRole("button", { name: "Hands-free", exact: true }).click();
  const start = performance.now();
  await page.getByRole("button", { name: "Speak", exact: true }).click();
  await page.waitForURL(/\/app\/farm\/weather/, { timeout: 30000 });
  return { handsFreeMs: Math.round(performance.now() - start) };
});

// 3. A price without a district gets one short question back, not a guess.
await withMic("te-maize-no-district", async (page) => {
  await pick(page, "తెలుగు");
  await page.getByRole("button", { name: "Speak", exact: true }).click();
  await page.waitForTimeout(4600);
  await page.getByRole("button", { name: "Done", exact: true }).click();
  const review = page.getByRole("textbox", { name: "Check what I heard" });
  await review.waitFor({ timeout: 30000 });
  const heard = await review.inputValue();
  await page.getByRole("button", { name: "Go", exact: true }).click();
  try {
    await page.getByText(/ఏ జిల్లా/).first().waitFor({ timeout: 15000 });
  } catch {
    throw new Error(`no district question; heard "${heard}"`);
  }
  assert.match(new URL(page.url()).pathname, /^\/app\/ask$/);
  return { heard };
});

// 4. A spoken write goes to the assistant and must not be saved without a tap.
await withMic("te-record-sale", async (page) => {
  await pick(page, "తెలుగు");
  await page.getByRole("button", { name: "Speak", exact: true }).click();
  await page.waitForTimeout(5600);
  await page.getByRole("button", { name: "Done", exact: true }).click();
  const review = page.getByRole("textbox", { name: "Check what I heard" });
  await review.waitFor({ timeout: 30000 });
  const heard = await review.inputValue();
  const turn = page.waitForResponse((r) => r.url().endsWith("/api/assistant"), { timeout: 90000 });
  await page.getByRole("button", { name: "Go", exact: true }).click();
  const res = await turn;
  const body = await res.json().catch(() => ({}));
  const confirmations = (body.confirmations?.length ?? 0) + (body.confirmation ? 1 : 0);
  const writes = (body.uiActions ?? []).filter((a) => !["navigate", "set_ui_control", "highlight", "open_panel", "set_locale"].includes(a.type));
  assert.equal(writes.length, 0, "voice turn must not carry a direct write action");
  return { heard, status: res.status(), reply: body.reply, confirmations };
});

console.log(JSON.stringify(results, null, 1));
process.exitCode = results.every((r) => r.ok) ? 0 : 1;
