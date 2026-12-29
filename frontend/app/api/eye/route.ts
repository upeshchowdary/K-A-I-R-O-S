/**
 * POST /api/eye: one photo in, one Eye reading out (server side; keys never reach the browser).
 * form fields: photo (JPEG/PNG/WebP, <= 4 MB, already downscaled by the browser), kind (optional:
 * the farmer's own answer when Eye asked), quality (optional JSON from the browser gate).
 *
 * Decision rules (never confidently wrong):
 * - A vision model looks at the photo and reasons about it (any crop, any problem). For a leaf, a
 *   second model of a different family looks too. Eye states the crop and problem (ACCEPTED_TRIAGE)
 *   only when both name the same ones; otherwise it shows both as possible (UNCERTAIN, no %).
 * - What to spray comes only from the government list of registered uses for that crop and problem,
 *   never from a model. Facts about a pack come from the government lists; what the label itself
 *   says is shown separately, as "the label says". A pack label is read twice, by two model
 *   families; contradicting readings are both shown, with no uses or nutrient advice.
 */
import { NextResponse } from "next/server";
import { refused } from "@/lib/server-guard";
import { askVision, isBusy, visionConfigured, within, type Vision } from "./vision";
import { fertilizerReading, pesticideReading } from "@/lib/eye/server/pack";
import { isPhoto } from "@/lib/eye/quality";
import type { EyeKind, EyeReading, Quality } from "@/lib/eye/types";
import { classifyLeaf } from "@/lib/eye/server/m04";
import { m04On, riceLeaf, riceOf, singleLeaf, STRONG, twoLeaf } from "@/lib/eye/server/leaf";

export const runtime = "nodejs";
const MAX = 4 * 1024 * 1024;

const KIND: Record<Vision["subject"], EyeKind | "other"> = {
  plant_leaf_or_crop: "leaf", pesticide_pack: "pesticide", fertilizer_pack: "fertilizer", other: "other",
};
const ok = (reading: EyeReading, provider: string) => NextResponse.json({ reading, provider }, { headers: { "Cache-Control": "no-store" } });

/** One photo takes 10 to 40 s; past this the page says "busy, try again" instead of waiting for minutes. */
const DEADLINE_MS = 110_000;

export async function POST(req: Request) {
  const no = refused(req, "eye", 8);
  if (no) return no;
  const end = Date.now() + DEADLINE_MS, left = () => end - Date.now();
  if (!visionConfigured() && !m04On()) return NextResponse.json({ error: "not_configured" }, { status: 503 });
  let form: FormData;
  try { form = await req.formData(); } catch { return NextResponse.json({ error: "bad_form" }, { status: 400 }); }
  const photo = form.get("photo");
  if (!(photo instanceof Blob) || !/^image\/(jpeg|png|webp)$/.test(photo.type) || photo.size > MAX || photo.size < 1000) {
    return NextResponse.json({ error: "bad_photo" }, { status: 400 });
  }
  const want = String(form.get("kind") ?? "");
  let quality: Quality = { ok: true, issues: [], sharpness: 0, luma: 0, width: 0, height: 0 };
  try { quality = { ...quality, ...JSON.parse(String(form.get("quality") ?? "{}")) }; } catch { /* keep default */ }

  const bytes = Buffer.from(await photo.arrayBuffer());
  if (!isPhoto(bytes)) return NextResponse.json({ error: "bad_photo" }, { status: 400 });
  let v: Vision;
  try { v = await within(left() - 35_000, askVision(bytes)); }
  catch (e) {
    // no vision opinion: a paddy leaf can still get the trained model's answer (only if switched on), never "confirmed"
    const m = (want === "leaf" || !want) && m04On() ? await classifyLeaf(bytes).catch(() => null) : null;
    const r = m ? riceLeaf(m, null) : null;
    if (r) return ok({ answer: r, route: { guess: "leaf", confidence: 0.5, ask: false }, quality }, "m04");
    if (isBusy(e)) return NextResponse.json({ error: "busy" }, { status: 429, headers: { "Retry-After": "60" } });
    return NextResponse.json({ error: "vision_failed", detail: String((e as Error).message).slice(0, 80) }, { status: 502 });
  }

  const guess = KIND[v.subject];
  const kind = (["leaf", "pesticide", "fertilizer"].includes(want) ? want : guess) as EyeKind | "other";
  const route = { guess, confidence: want ? 1 : Math.max(0.5, v.confidence), ask: kind === "other" };
  let answer: EyeReading["answer"];
  let provider = v.model;
  if (kind === "leaf" && !STRONG.includes(v.family) && left() > 45_000) {
    // Backup models cannot confirm a leaf (leaf.ts). When the main model was busy, give it one more
    // chance after a short pause (2026-12-23 test: it was busy for about half the photos).
    await new Promise((ok) => setTimeout(ok, 8000));
    const again = await within(left() - 25_000, askVision(bytes, [], STRONG)).catch(() => null);
    if (again) { v = again; provider = v.model; }
  }
  if (kind === "leaf") {
    const m = riceOf(v) && m04On() ? await classifyLeaf(bytes).catch(() => null) : null;
    const fromM04 = m && riceLeaf(m, v);
    if (fromM04) answer = fromM04;
    else {
      // the independent second look: a different model family on the same photo
      const second = await within(left(), askVision(bytes, [v.family])).catch(() => null);
      answer = second ? twoLeaf(v, second) : singleLeaf(v);
      if (second) provider = `${v.model} + ${second.model}`;
    }
  } else if (kind === "pesticide" || kind === "fertilizer") {
    // the independent second reading of the label (pack.ts): agreeing readings confirm, contradicting ones are both shown
    const second = await within(left(), askVision(bytes, [v.family])).catch(() => null);
    answer = kind === "pesticide" ? pesticideReading(v, second) : fertilizerReading(v, second);
    if (second) provider = `${v.model} + ${second.model}`;
  } else answer = { kind: "other" };
  return ok({ answer, route, quality }, provider);
}
