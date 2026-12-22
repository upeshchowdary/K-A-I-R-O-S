/**
 * Vision opinion for Eye (server only): what the photo shows, which crop, the visible problem, and
 * what a pack label says. Provider order: EYE_VISION_ORDER (default "openrouter,gemini,groq,openai"), each used
 * only when its key is set (one key per provider, no rotation). The model only *reads and names*; every fact Eye shows about a product comes from the
 * government lists, and nothing it writes is shown as advice.
 */
import { z } from "zod";
import { readServerVar } from "@/lib/assistant/server/env";

const env = (k: string) => readServerVar(k) ?? process.env[k];

export const visionSchema = z.object({
  subject: z.enum(["plant_leaf_or_crop", "pesticide_pack", "fertilizer_pack", "other"]),
  crop: z.string().default("unknown"),
  condition_name: z.string().default("cannot tell"),
  rice_condition: z.string().default("cannot_tell"),
  confidence: z.coerce.number().min(0).max(1).default(0),
  label_active_ingredient: z.string().default(""),
  label_strength_formulation: z.string().default(""),
  label_npk_grade: z.string().default(""),
  label_product_name: z.string().default(""),
  label_pack_size_kg: z.coerce.number().nullable().default(null),
  label_mrp_rupees: z.coerce.number().nullable().default(null),
  label_expiry: z.string().default(""),
});
export type Vision = z.infer<typeof visionSchema> & { provider: string };

export const RICE = ["bacterial_leaf_blight", "blast", "brown_spot", "healthy", "hispa", "leaf_scald", "leaf_smut",
  "narrow_brown_spot", "neck_blast", "sheath_blight", "tungro"] as const;

const PROMPT = `You are an agronomist checking a farmer's photo in Andhra Pradesh, India. Reply with one JSON object only, with keys:
subject (one of plant_leaf_or_crop, pesticide_pack, fertilizer_pack, other),
crop (common English name of the plant, or "unknown"),
condition_name (the main visible disease, pest or deficiency in plain English, "healthy", or "cannot tell"),
rice_condition (only for rice/paddy: one of ${RICE.join(", ")}, other_problem, cannot_tell; else not_rice),
confidence (0 to 1: your probability that crop and condition are both right; be strict, a photo rarely proves a disease),
label_active_ingredient, label_strength_formulation (e.g. "75% WP"), label_npk_grade (e.g. "18-46-0"),
label_product_name, label_pack_size_kg (number or null), label_mrp_rupees (number or null), label_expiry ("YYYY-MM" or "").
Copy label text exactly as printed; leave a field "" when it is not readable. Never guess label text.`;

async function gemini(jpeg: Buffer, key: string): Promise<unknown> {
  const model = env("EYE_GEMINI_MODEL") ?? "gemini-2.5-flash";
  const r = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`, {
    method: "POST",
    headers: { "x-goog-api-key": key, "Content-Type": "application/json" },
    body: JSON.stringify({
      contents: [{ parts: [{ text: PROMPT }, { inline_data: { mime_type: "image/jpeg", data: jpeg.toString("base64") } }] }],
      generationConfig: { responseMimeType: "application/json", temperature: 0 },
    }),
    signal: AbortSignal.timeout(45_000),
  });
  if (!r.ok) throw new Error(`gemini ${r.status}`);
  const j = (await r.json()) as { candidates?: { content?: { parts?: { text?: string }[] } }[] };
  return JSON.parse(j.candidates?.[0]?.content?.parts?.[0]?.text ?? "{}");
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
      signal: AbortSignal.timeout(45_000),
    });
    if (r.status === 429) {
      if (/insufficient_quota|credit/i.test(await r.clone().text())) throw new Error("no credit");
      const wait = Math.min(20, Number(r.headers.get("retry-after")) || 3 * (attempt + 1));
      await new Promise((ok) => setTimeout(ok, wait * 1000)); continue;
    }
    if (!r.ok) throw new Error(`${new URL(url).host} ${r.status}`);
    const j = (await r.json()) as { choices?: { message?: { content?: string } }[] };
    return JSON.parse(j.choices?.[0]?.message?.content ?? "{}");
  }
  throw new Error("rate limited");
}

const PROVIDERS: Record<string, { key: string; run: (jpeg: Buffer, key: string) => Promise<unknown> }> = {
  openai: { key: "OPENAI_API_KEY", run: (j, k) => chat("https://api.openai.com/v1/chat/completions", env("EYE_OPENAI_MODEL") ?? "gpt-5.4-mini", j, k) },
  gemini: { key: "GEMINI_API_KEY", run: gemini },
  openrouter: { key: "OPENROUTER_API_KEY", run: (j, k) => chat("https://openrouter.ai/api/v1/chat/completions", env("EYE_OPENROUTER_MODEL") ?? "google/gemini-2.5-flash", j, k) },
  groq: { key: "GROQ_API_KEY", run: (j, k) => chat("https://api.groq.com/openai/v1/chat/completions", env("EYE_GROQ_MODEL") ?? "qwen/qwen3.8-27b", j, k) },
};
const order = () => (env("EYE_VISION_ORDER") ?? "openrouter,gemini,groq,openai").split(",").map((x) => x.trim()).filter((x) => PROVIDERS[x] && env(PROVIDERS[x]!.key));

export function visionConfigured(): boolean {
  return order().length > 0;
}

/** First configured provider that answers; a failure (limit, outage) moves to the next one. */
export async function askVision(jpeg: Buffer): Promise<Vision> {
  let last: unknown = new Error("not configured");
  for (const name of order()) {
    try {
      return { ...visionSchema.parse(await PROVIDERS[name]!.run(jpeg, env(PROVIDERS[name]!.key)!)), provider: name };
    } catch (e) { last = e; }
  }
  throw last;
}
