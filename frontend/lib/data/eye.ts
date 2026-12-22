"use client";
/**
 * Eye data adapter: the only module the Eye page reads from.
 *
 * Today (demo): the photo quality gate is real and runs in the browser; the router uses one weak
 * signal (share of green pixels) and asks the farmer whenever it is not clear; the reading is a
 * labelled sample of the kind chosen. Nothing leaves the browser.
 *
 * Live (when the backend serves POST /api/v1/eye/scans): replace `readPhoto` with an upload of
 * `prepared.upload` returning the same `EyeReading`; the page does not change.
 */
import type { Result } from "@/lib/demo/types";
import type { EyeKind, EyeReading, Quality, Route } from "@/lib/eye/types";
import { prepare, type Prepared } from "@/lib/eye/quality";
import { postEyePhoto } from "@/lib/api/client";
import { EYE_SAMPLES, FERTILIZER_SAMPLES, LEAF_SAMPLES, PESTICIDE_SAMPLE } from "@/lib/demo/eye";

const SAMPLE_SOURCE = { id: "eye-sample", name: { en: "Sample reading (models not connected)" }, kind: "model-estimate" as const };
const ok = (data: EyeReading): Result<EyeReading> => ({ status: "ok", data, source: SAMPLE_SOURCE, demoOnly: true });

export const eyeSamples = EYE_SAMPLES;
export { prepare };
export type { Prepared };

/** Demo router: a strongly green photo is a leaf, a photo with almost no green is a pack; else ask. */
export function routeDemo(green: number): Route {
  if (green >= 0.3) return { guess: "leaf", confidence: Math.min(0.95, 0.6 + green / 2), ask: false };
  if (green <= 0.04) return { guess: "pesticide", confidence: 0.55, ask: true }; // pack, but which kind? the farmer says
  return { guess: "other", confidence: 0.3, ask: true };
}

function answerFor(kind: EyeKind, sampleId?: string): EyeReading["answer"] {
  if (kind === "leaf") return LEAF_SAMPLES[sampleId ?? "blast"] ?? LEAF_SAMPLES.blast!;
  if (kind === "fertilizer") return FERTILIZER_SAMPLES[sampleId ?? "urea"] ?? FERTILIZER_SAMPLES.urea!;
  return PESTICIDE_SAMPLE;
}

const SAMPLE_QUALITY: Quality = { ok: true, issues: [], sharpness: 180, luma: 120, width: 1600, height: 1200 };

const LIVE_SOURCE = (provider: string) => ({ id: "eye-live", name: { en: `Eye (${provider})` }, kind: "model-estimate" as const });
let liveOff = false; // the server said it has no model configured: stay on samples for this visit

/** Read a photo the farmer took. `kind` is the farmer's own answer when the router asked. */
export async function readPhoto(p: Prepared, kind?: EyeKind): Promise<Result<EyeReading>> {
  if (!p.quality.ok) return ok({ answer: { kind: "unclear", issues: p.quality.issues }, route: { guess: "other", confidence: 0, ask: false }, quality: p.quality });
  if (!liveOff) {
    const form = new FormData();
    form.set("photo", p.upload, "photo.jpg");
    form.set("quality", JSON.stringify(p.quality));
    if (kind) form.set("kind", kind);
    const r = await postEyePhoto(form);
    if (r.status === 200) {
      const { reading, provider } = r.data as { reading: EyeReading; provider: string };
      return { status: reading.route.ask ? "partial" : "ok", data: reading, source: LIVE_SOURCE(provider), demoOnly: true };
    }
    if (r.status === 503) liveOff = true;
    else if (r.status === 429) return { status: "error", data: null, demoOnly: true, uncertainty: { en: "busy" } };
    else return { status: "error", data: null, demoOnly: true };
  }
  await new Promise((r) => setTimeout(r, 650)); // demo: about as long as the live call, so the states read the same
  const route = kind ? { guess: kind, confidence: 1, ask: false } : routeDemo(p.green);
  if (route.ask) return { status: "partial", data: { answer: { kind: "other" }, route, quality: p.quality }, source: SAMPLE_SOURCE, demoOnly: true };
  return ok({ answer: answerFor(route.guess as EyeKind), route, quality: p.quality });
}

/** Read one of the built-in samples (no photo). */
export async function readSample(id: string): Promise<Result<EyeReading>> {
  await new Promise((r) => setTimeout(r, 650));
  const s = EYE_SAMPLES.find((x) => x.id === id);
  if (!s) return { status: "empty", data: null, demoOnly: true };
  if (s.kind === "unclear") {
    const quality: Quality = { ok: false, issues: ["blurry"], sharpness: 12, luma: 118, width: 1600, height: 1200 };
    return ok({ answer: { kind: "unclear", issues: quality.issues }, route: { guess: "other", confidence: 0, ask: false }, quality });
  }
  return ok({ answer: answerFor(s.kind, s.id), route: { guess: s.kind, confidence: 0.97, ask: false }, quality: SAMPLE_QUALITY });
}
