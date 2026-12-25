/**
 * Vision opinions for Eye (server only): what the photo shows, which crop, the visible problem, and
 * what a pack label says. The model looks and reasons about the photo itself (any crop, any problem);
 * it is not limited to a fixed list.
 *
 * Providers, in the order EYE_VISION_ORDER (default "gemini,gemma,openrouter,groq"), each used only
 * when its key is set (one key per provider, no rotation):
 * - gemini: Google Gemini Flash through the owner's GEMINI_API_KEY. EYE_GEMINI_MODELS lists the models
 *   to try in turn when one is overloaded (never a "lite" model: it called a maize leaf "rice blast").
 * - gemma: Google Gemma 4 31B on the same key: a different model, used as the independent second opinion.
 * - openrouter, groq: further fallbacks.
 * For a leaf, Eye asks two providers of different model families and only states a problem when they
 * agree (route.ts). Product facts always come from the government lists, never from the model.
 */
import { z } from "zod";
import { readServerVar } from "@/lib/assistant/server/env";

const env = (k: string) => readServerVar(k) ?? process.env[k];

const str = z.preprocess((x) => (x == null ? undefined : Array.isArray(x) ? x.join(", ") : String(x)), z.string().default(""));
export const visionSchema = z.object({
  subject: z.enum(["plant_leaf_or_crop", "pesticide_pack", "fertilizer_pack", "other"]).catch("other"),
  crop: str.transform((s) => s || "unknown"),
  condition_name: str.transform((s) => s || "cannot tell"),
  condition_type: str,
  other_possible: z.preprocess((x) => (Array.isArray(x) ? x : typeof x === "string" && x ? x.split(/[;,]/) : []), z.array(z.coerce.string()).default([])).transform((a) => a.map((s) => s.trim()).filter(Boolean).slice(0, 3)),
  visible_signs: str,
  rice_condition: str.transform((s) => s || "cannot_tell"),
  confidence: z.coerce.number().min(0).max(1).catch(0).default(0),
  label_product_name: str,
  label_product_type: str,
  label_active_ingredient: str,
  label_strength_formulation: str,
  label_npk_grade: str,
  label_uses: str,
  label_maker: str,
  label_pack_size_kg: z.coerce.number().nullable().catch(null).default(null),
  label_mrp_rupees: z.coerce.number().nullable().catch(null).default(null),
  label_expiry: str,
});
export type Vision = z.infer<typeof visionSchema> & { provider: string; family: string; model: string };

export const RICE = ["bacterial_leaf_blight", "blast", "brown_spot", "healthy", "hispa", "leaf_scald", "leaf_smut",
  "narrow_brown_spot", "neck_blast", "sheath_blight", "tungro"] as const;

/**
 * Common problems per crop in Andhra Pradesh. Research on 27 agriculture datasets (Ranario & Earles,
 * arXiv 2512.15977) found vision models name diseases markedly better when given the options for that
 * crop. The model may still name something not listed when nothing fits.
 */
export const CROP_OPTIONS: Record<string, string[]> = {
  "paddy (rice)": ["blast (leaf, node or neck)", "bacterial leaf blight", "brown spot", "sheath blight", "sheath rot", "false smut", "tungro", "leaf folder", "stem borer (dead heart or white ear)", "brown planthopper (hopper burn)", "gall midge", "hispa", "zinc deficiency", "nitrogen deficiency"],
  chilli: ["leaf curl virus", "thrips", "yellow mite", "anthracnose (fruit rot or die-back)", "powdery mildew", "cercospora leaf spot", "bacterial leaf spot", "whitefly", "aphids", "fruit borer", "nitrogen deficiency"],
  cotton: ["pink bollworm", "american bollworm", "whitefly", "jassids (leafhopper)", "aphids", "thrips", "mealybug", "leaf reddening", "alternaria leaf spot", "bacterial blight", "grey mildew", "cotton leaf curl virus", "wilt or root rot"],
  maize: ["fall armyworm", "turcicum (northern) leaf blight", "maydis (southern) leaf blight", "common rust", "polysora rust", "grey leaf spot", "downy mildew", "stem borer", "banded leaf and sheath blight", "zinc deficiency"],
  groundnut: ["early leaf spot (tikka)", "late leaf spot", "rust", "collar rot", "stem rot", "bud necrosis virus", "leaf miner", "thrips", "tobacco caterpillar (spodoptera)", "iron chlorosis"],
  turmeric: ["leaf blotch (taphrina)", "leaf spot (colletotrichum)", "rhizome rot", "shoot borer", "scale insects"],
  "cauliflower or cabbage": ["diamondback moth", "black rot", "alternaria leaf spot", "downy mildew", "aphids", "cabbage butterfly", "club root", "boron deficiency"],
  sugarcane: ["red rot", "smut", "wilt", "grassy shoot", "rust", "pokkah boeng", "early shoot borer", "top borer", "woolly aphid", "white grub", "pyrilla"],
  tomato: ["early blight", "late blight", "leaf curl virus", "septoria leaf spot", "bacterial spot", "fruit borer", "leaf miner (tuta)", "whitefly"],
  brinjal: ["shoot and fruit borer", "little leaf", "phomopsis blight", "epilachna beetle", "jassids", "whitefly"],
  mango: ["anthracnose", "powdery mildew", "hoppers", "mealybug", "fruit fly", "sooty mould", "malformation"],
  banana: ["sigatoka leaf spot", "panama wilt", "bunchy top virus", "pseudostem weevil"],
  citrus: ["canker", "greening", "leaf miner", "scab", "psylla", "die-back"],
};
const OPTIONS_TEXT = Object.entries(CROP_OPTIONS).map(([c, o]) => `- ${c}: ${o.join("; ")}`).join("\n");

/**
 * How to tell apart the look-alikes the field test confused (2026-12-22: chilli thrips vs mites vs
 * leaf curl virus; anthracnose vs cercospora), plus other common pairs. Standard field-diagnosis signs;
 * a symptom list like this is part of what lifted accuracy most in the SAGE study (arXiv 2605.09768).
 */
const TELLS = [
  "chilli thrips: leaves curl UPWARD into a boat shape; silvery or brown streaks on the underside; fruits scarred.",
  "chilli yellow (broad) mite: leaves curl DOWNWARD, become narrow and thick with long stalks; bronzed underside; new growth stunted.",
  "chilli leaf curl virus: leaves small, puckered and crinkled, often pale or yellow between veins; plant bushy and stunted with short internodes; whiteflies present. A plant can have thrips or mites AND the virus.",
  "chilli anthracnose: sunken spots with rings of black dots on fruits; twigs die back from the tip; irregular brown patches on leaves. Cercospora: round leaf spots with a pale grey centre and dark brown edge (frog-eye).",
  "groundnut early leaf spot (tikka): brown spots with a yellow halo, clearer on the upper surface. Late leaf spot: darker, almost black spots, mostly on the lower surface, little halo. Rust: orange-brown raised pustules on the lower surface.",
  "paddy blast: spindle or diamond spots with a grey centre and brown edge; on nodes or neck, black rot. Brown spot: smaller oval brown spots, evenly scattered, often with a yellow halo.",
  "maize turcicum blight: long cigar-shaped grey-green to tan lesions. Maydis blight: small tan rectangles between veins. Rust: small powdery brown pustules on both surfaces.",
  "tomato early blight: brown spots with concentric rings on older leaves. Late blight: large dark water-soaked patches, white mould under the leaf in humid weather.",
].map((t) => `- ${t}`).join("\n");

const PROMPT = `You are an experienced plant pathologist and agronomist checking a farmer's photo in Andhra Pradesh, India.
Look at the photo itself and reason from what you see: leaf shape, venation, plant parts, lesion colour, shape, margin, halo, pattern, insects or eggs. The plant can be any crop or plant, not only common ones.
Work in two steps. First decide which plant it is. Then decide the problem: if the plant is one of the crops below, pick condition_name from its list when one fits what you see; if none fits, name the problem yourself.
${OPTIONS_TEXT}
Signs that tell common look-alikes apart (check these before you choose):
${TELLS}
If two problems are both visible, name the main one in condition_name and the other first in other_possible.
If the photo shows a whole field or plants from far away, so leaves and insects cannot be seen up close, set condition_name to "cannot tell" unless the damage is plainly visible from that distance; never guess a pest you cannot actually see.
Reply with ONE JSON object only (no other text), with keys:
subject: one of plant_leaf_or_crop, pesticide_pack, fertilizer_pack, other,
crop: common English name of the plant (e.g. "paddy (rice)", "chilli", "groundnut"), or "unknown" if you cannot tell,
condition_name: the single most likely visible disease, pest or deficiency by its common English name (e.g. "northern corn leaf blight", "early leaf spot (tikka)"), or "healthy", or "cannot tell",
condition_type: one of fungal, bacterial, viral, insect_pest, mite, nematode, nutrient_deficiency, physiological, healthy, cannot_tell,
other_possible: array of up to 2 other conditions that could look like this (most likely first), [] if none,
visible_signs: one short sentence on what you actually see in the photo that supports your answer,
rice_condition: only for rice/paddy, one of ${RICE.join(", ")}, other_problem, cannot_tell; else not_rice,
confidence: 0 to 1, your probability that crop and condition_name are both right; be strict,
label_product_name, label_product_type (e.g. insecticide, fungicide, herbicide, fertilizer, micronutrient, bio-fertilizer, growth promoter),
label_active_ingredient, label_strength_formulation (e.g. "75% WP"), label_npk_grade (e.g. "18-46-0"),
label_uses: the crops and pests or purpose printed on the label, copied briefly,
label_maker, label_pack_size_kg (number or null), label_mrp_rupees (number or null), label_expiry ("YYYY-MM" or "").
For packs, copy label text exactly as printed and leave a field "" when it is not readable. Never guess label text.
If the photo is not clear enough to judge, say "cannot tell" rather than guess.`;

/** Parse the first JSON object in a model reply (some models add text or code fences around it). */
export function firstJson(text: string): unknown {
  const s = text.indexOf("{");
  if (s < 0) throw new Error("no json");
  for (let e = text.lastIndexOf("}"); e > s; e = text.lastIndexOf("}", e - 1)) {
    try { return JSON.parse(text.slice(s, e + 1)); } catch { /* try a shorter span */ }
  }
  throw new Error("bad json");
}

class Busy extends Error { constructor(m: string) { super(m); this.name = "Busy"; } }
const sleep = (ms: number) => new Promise((ok) => setTimeout(ok, ms));
const TIMEOUT = 40_000; // a stuck model must leave time for the next one within the route's own limit

/** One Google AI Studio call. JSON mode only for Gemini (Gemma does not take it). */
async function google(model: string, jpeg: Buffer, key: string): Promise<unknown> {
  const json = /^gemini/.test(model);
  for (let attempt = 0; attempt < 2; attempt++) {
    const r = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`, {
      method: "POST",
      headers: { "x-goog-api-key": key, "Content-Type": "application/json" },
      body: JSON.stringify({
        contents: [{ parts: [{ text: PROMPT }, { inline_data: { mime_type: "image/jpeg", data: jpeg.toString("base64") } }] }],
        generationConfig: { temperature: 0, ...(json ? { responseMimeType: "application/json" } : {}) },
      }),
      signal: AbortSignal.timeout(TIMEOUT),
    });
    if (r.status === 503 || r.status === 429) {
      if (r.status === 429 || attempt === 1) throw new Busy(`${model} ${r.status}`); // quota: no retry
      await sleep(4000); continue;
    }
    if (!r.ok) throw new Error(`${model} ${r.status}`);
    const j = (await r.json()) as { candidates?: { content?: { parts?: { text?: string; thought?: boolean }[] } }[] };
    const text = (j.candidates?.[0]?.content?.parts ?? []).filter((p) => !p.thought).map((p) => p.text ?? "").join("");
    return firstJson(text);
  }
  throw new Busy(`${model} busy`);
}

async function chat(url: string, model: string, jpeg: Buffer, key: string): Promise<unknown> {
  for (let attempt = 0; attempt < 3; attempt++) {
    const r = await fetch(url, {
      method: "POST",
      headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
      body: JSON.stringify({
        model, ...(/gpt-5/.test(model) ? { reasoning_effort: "low" } : /^o\d/.test(model) ? {} : { temperature: 0 }), response_format: { type: "json_object" },
        messages: [{ role: "user", content: [{ type: "text", text: PROMPT }, { type: "image_url", image_url: { url: `data:image/jpeg;base64,${jpeg.toString("base64")}` } }] }],
      }),
      signal: AbortSignal.timeout(TIMEOUT),
    });
    if (r.status === 429 || r.status === 503) {
      if (/insufficient_quota|credit/i.test(await r.clone().text())) throw new Error("no credit");
      if (attempt === 2) throw new Busy(`${new URL(url).host} ${r.status}`);
      const wait = Math.min(20, Number(r.headers.get("retry-after")) || 3 * (attempt + 1));
      await sleep(wait * 1000); continue;
    }
    if (!r.ok) throw new Error(`${new URL(url).host} ${r.status}`);
    const j = (await r.json()) as { choices?: { message?: { content?: string } }[] };
    return firstJson(j.choices?.[0]?.message?.content ?? "");
  }
  throw new Busy("rate limited");
}

const familyOf = (model: string) => (model.match(/gemini|gemma|qwen|llama|gpt|nemotron|mistral|pixtral|claude/i)?.[0] ?? model).toLowerCase();

interface Provider { key: string; models: () => string[]; run: (model: string, jpeg: Buffer, key: string) => Promise<unknown> }
const PROVIDERS: Record<string, Provider> = {
  gemini: { key: "GEMINI_API_KEY", models: () => (env("EYE_GEMINI_MODELS") ?? "gemini-3-flash-preview,gemini-flash-latest").split(","), run: google },
  gemma: { key: "GEMINI_API_KEY", models: () => (env("EYE_GEMMA_MODELS") ?? "gemma-4-31b-it,gemma-4-26b-a4b-it").split(","), run: google },
  openrouter: { key: "OPENROUTER_API_KEY", models: () => [env("EYE_OPENROUTER_MODEL") ?? "google/gemma-4-31b-it:free"], run: (m, j, k) => chat("https://openrouter.ai/api/v1/chat/completions", m, j, k) },
  groq: { key: "GROQ_API_KEY", models: () => [env("EYE_GROQ_MODEL") ?? "qwen/qwen3.8-27b"], run: (m, j, k) => chat("https://api.groq.com/openai/v1/chat/completions", m, j, k) },
  openai: { key: "OPENAI_API_KEY", models: () => [env("EYE_OPENAI_MODEL") ?? "gpt-5.4-mini"], run: (m, j, k) => chat("https://api.openai.com/v1/chat/completions", m, j, k) },
};
const order = () => (env("EYE_VISION_ORDER") ?? "gemini,gemma,openrouter,groq").split(",").map((x) => x.trim()).filter((x) => PROVIDERS[x] && env(PROVIDERS[x]!.key));

export function visionConfigured(): boolean {
  return order().length > 0;
}

/** An answer in time, or "busy". */
export function within<T>(ms: number, work: Promise<T>): Promise<T> {
  let timer: ReturnType<typeof setTimeout>;
  return Promise.race([work, new Promise<never>((_, no) => { timer = setTimeout(() => no(new Busy("took too long")), Math.max(0, ms)); })]).finally(() => clearTimeout(timer));
}

/** True when every provider failed only because it was overloaded or out of quota (try again later). */
export const isBusy = (e: unknown) => e instanceof Busy;

/**
 * First configured provider (and model) that answers, skipping model families in `exclude` so a
 * second opinion is independent of the first. An overloaded model moves on to the next one.
 */
export async function askVision(jpeg: Buffer, exclude: string[] = [], only?: string[]): Promise<Vision> {
  let last: unknown = new Error("not configured");
  let sawBusy = false;
  for (const name of order()) {
    const p = PROVIDERS[name]!;
    for (const model of p.models().map((m) => m.trim()).filter(Boolean)) {
      const family = familyOf(model);
      if (exclude.includes(family) || (only && !only.includes(family))) continue;
      try {
        return { ...visionSchema.parse(await p.run(model, jpeg, env(p.key)!)), provider: name, family, model };
      } catch (e) {
        last = e;
        if (e instanceof Busy || (e instanceof Error && e.name === "TimeoutError")) sawBusy = true;
      }
    }
  }
  // the main model busy or over its limit and the backups failed too: "try again", not "cannot read"
  if (sawBusy) throw new Busy(last instanceof Error ? last.message : "busy");
  throw last;
}
