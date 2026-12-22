/**
 * POST /api/eye: one photo in, one Eye reading out (server side; keys never reach the browser).
 * form fields: photo (JPEG/PNG/WebP, <= 4 MB, already downscaled by the browser), kind (optional:
 * the farmer's own answer when Eye asked), quality (optional JSON from the browser gate).
 *
 * Decision rules (never confidently wrong):
 * - The vision model only reads and names. Facts about products come from the government lists.
 * - A leaf answer is ACCEPTED_TRIAGE only when two independent opinions agree (the trained leaf
 *   model + the vision model). With one opinion it is shown as UNCERTAIN: "likely", not "is".
 */
import { NextResponse } from "next/server";
import { askVision, visionConfigured, RICE, type Vision } from "./vision";
import { describePesticide, registeredFor } from "@/lib/eye/server/reference";
import { describeFertilizer } from "@/lib/eye/fertilizers";
import { careFor } from "@/lib/eye/care";
import type { EyeKind, EyeReading, LeafReading, Quality } from "@/lib/eye/types";
import { classifyLeaf, m04Available, type M04Result } from "@/lib/eye/server/m04";
import { readServerVar } from "@/lib/assistant/server/env";

export const runtime = "nodejs";
const MAX = 4 * 1024 * 1024;

const KIND: Record<Vision["subject"], EyeKind | "other"> = {
  plant_leaf_or_crop: "leaf", pesticide_pack: "pesticide", fertilizer_pack: "fertilizer", other: "other",
};
const titleCase = (s: string) => s.replace(/_/g, " ").replace(/\b\w/g, (c) => c.toUpperCase()).replace(/\bOf\b/g, "of");

// M04 v1 failed the outside-dataset test (2026-12-22: 26% top-1, 32% precision when confident on
// 2,666 photos from two other farms' datasets), so it is OFF unless EYE_M04=on (for testing only).
const m04On = () => (readServerVar("EYE_M04") ?? process.env.EYE_M04) === "on" && m04Available();
const M04_NOTE = "Trained paddy model M04 (EfficientNet-B0, 2026-12): 97% correct when confident on 2,133 held-out photos from its training sources. Not yet field-tested in Andhra Pradesh.";

/** Paddy leaf with the trained model as one opinion and the vision model (if any) as the other. */
function riceLeaf(m: M04Result, v: Vision | null): LeafReading | null {
  if (m.decision === "UNSUPPORTED") return null; // not a paddy leaf the model knows: never force a rice answer
  const top = m.top[0]!;
  const agree = !!v && v.rice_condition === top.label;
  const confirmed = m.decision === "ACCEPTED_TRIAGE" && agree; // two independent opinions agree
  const healthy = top.label === "healthy";
  if (healthy && !confirmed) {
    return { kind: "leaf", crop: { en: "Paddy (rice)" }, decision: "UNCERTAIN",
      guesses: m.top.map((g) => ({ label: g.label, name: { en: titleCase(g.label) }, kind: g.label === "healthy" ? "healthy" as const : "disease" as const, p: g.p })),
      steps: [{ en: "Eye cannot clear this leaf as healthy from one check. Take one leaf close up, in shade, and check again; show the plants to the agriculture assistant if they look unwell." }],
      registered: [], model: { id: "M04", version: "2026-12", trainedOn: { en: M04_NOTE } } };
  }
  const care = careFor(top.label, healthy);
  const nameOf = (l: string) => (l === "healthy" ? "Healthy leaf" : titleCase(l));
  // The checks disagree: no percentages (a big number next to "not sure" misleads); both names as possible.
  const disagree = !!v && !agree && (RICE as readonly string[]).includes(v.rice_condition);
  const guesses = disagree
    ? [top.label, v!.rice_condition].map((l) => ({ label: l, name: { en: nameOf(l) }, kind: l === "healthy" ? "healthy" as const : "disease" as const, p: 0 }))
    : m.top.map((g) => ({ label: g.label, name: { en: nameOf(g.label) }, kind: g.label === "healthy" ? "healthy" as const : "disease" as const, p: g.p }));
  return {
    kind: "leaf", crop: { en: "Paddy (rice)" },
    decision: confirmed ? "ACCEPTED_TRIAGE" : "UNCERTAIN",
    guesses, singleOpinion: disagree || undefined,
    signs: care.signs, steps: care.steps,
    registered: healthy ? [] : registeredFor("Rice", titleCase(top.label)),
    model: { id: "M04", version: "2026-12", trainedOn: { en: M04_NOTE + (confirmed ? ` The vision check (${v!.provider}) agrees.` : v ? ` The vision check (${v.provider}) does not agree, so Eye is not sure.` : " No second check was available.") } },
  };
}

function leaf(v: Vision): LeafReading {
  const isRice = /\b(rice|paddy)\b/i.test(v.crop) || (RICE as readonly string[]).includes(v.rice_condition);
  const label = isRice && (RICE as readonly string[]).includes(v.rice_condition) ? v.rice_condition : v.condition_name.toLowerCase();
  const healthy = /^healthy$/i.test(v.condition_name) || label === "healthy";
  const unknown = /cannot tell|^unknown$|cannot_tell/i.test(label) || /^unknown$/i.test(v.crop);
  const name = healthy ? "Healthy leaf" : titleCase(isRice && label !== v.condition_name.toLowerCase() ? label : v.condition_name);
  // One opinion never clears a leaf as healthy: a missed disease is the costly mistake.
  if (healthy || unknown) {
    return {
      kind: "leaf", crop: { en: unknown ? "Unknown crop" : isRice ? "Paddy (rice)" : titleCase(v.crop) }, decision: "UNSUPPORTED", guesses: [],
      steps: [{ en: "Eye cannot confirm from this photo. Take one leaf close up, in shade, filling the photo with the spots or the problem area." },
        { en: "If the plants look unwell, show a few leaves to the village agriculture assistant before buying anything." }],
      registered: [], singleOpinion: true,
      model: { id: `vision:${v.provider}`, version: "1", trainedOn: { en: "One opinion only (vision model)." } },
    };
  }
  const care = careFor(isRice ? label : null, false);
  return {
    kind: "leaf",
    crop: { en: isRice ? "Paddy (rice)" : titleCase(v.crop) },
    // one opinion only: never ACCEPTED. The trained leaf model is the second opinion for paddy.
    decision: "UNCERTAIN",
    guesses: [{ label, name: { en: name }, kind: "disease", p: Math.max(0, Math.min(1, v.confidence)) }],
    singleOpinion: true,
    signs: care.signs,
    steps: care.steps,
    registered: registeredFor(isRice ? "Rice" : v.crop, isRice ? titleCase(label) : v.condition_name),
    model: { id: `vision:${v.provider}`, version: "1", trainedOn: { en: "One opinion only (vision model). The trained leaf model is not connected yet, so Eye does not confirm a disease." } },
  };
}

export async function POST(req: Request) {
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
  let v: Vision;
  try { v = await askVision(bytes); }
  catch (e) {
    // no vision opinion (no key, quota): a paddy leaf can still get the trained model's answer, never "confirmed"
    const m = (want === "leaf" || !want) && m04On() ? await classifyLeaf(bytes).catch(() => null) : null;
    const r = m ? riceLeaf(m, null) : null;
    if (r) return NextResponse.json({ reading: { answer: r, route: { guess: "leaf", confidence: 0.5, ask: false }, quality } satisfies EyeReading, provider: "m04" }, { headers: { "Cache-Control": "no-store" } });
    return NextResponse.json({ error: "vision_failed", detail: String((e as Error).message).slice(0, 80) }, { status: 502 });
  }

  const guess = KIND[v.subject];
  const kind = (["leaf", "pesticide", "fertilizer"].includes(want) ? want : guess) as EyeKind | "other";
  const route = { guess, confidence: want ? 1 : Math.max(0.5, v.confidence), ask: kind === "other" };
  let answer: EyeReading["answer"];
  if (kind === "leaf") {
    const riceish = /\b(rice|paddy)\b/i.test(v.crop) || (RICE as readonly string[]).includes(v.rice_condition) || /^unknown$/i.test(v.crop);
    const m = riceish && m04On() ? await classifyLeaf(bytes).catch(() => null) : null;
    answer = (m && riceLeaf(m, v)) ?? leaf(v);
  }
  else if (kind === "pesticide") {
    const comp = [v.label_active_ingredient, v.label_strength_formulation].filter(Boolean).join(" ").trim();
    answer = !comp ? { kind: "unclear", issues: ["label"] } : describePesticide(comp, { confirmed: false, mrpPaise: v.label_mrp_rupees ? Math.round(v.label_mrp_rupees * 100) : null, expiresOn: /^\d{4}-\d{2}/.test(v.label_expiry) ? v.label_expiry.slice(0, 7) : null });
  } else if (kind === "fertilizer") {
    answer = describeFertilizer(v.label_npk_grade || null, v.label_product_name || null, v.label_pack_size_kg, v.label_mrp_rupees ? Math.round(v.label_mrp_rupees * 100) : null)
      ?? { kind: "unclear", issues: ["label"] };
  } else answer = { kind: "other" };
  return NextResponse.json({ reading: { answer, route, quality } satisfies EyeReading, provider: v.provider }, { headers: { "Cache-Control": "no-store" } });
}
