/**
 * What a card must obey before the site may show it. Used by tests/unit/knowledge.test.ts and
 * scripts/knowledge/check_links.mjs reads the same allow-list from data/knowledge/hosts.json.
 */
import { z } from "zod";
import hosts from "@/data/knowledge/hosts.json";
import type { Practice, Source } from "./types";

const line = z.strictObject({ t: z.string().min(8), s: z.array(z.string()).min(1).optional() });
const crop = z.enum(["paddy", "chilli", "cotton", "groundnut", "maize", "blackgram", "greengram", "chickpea", "redgram", "turmeric", "tomato", "banana", "mango", "all"]);
const stage = z.enum(["before-sowing", "nursery", "early", "flowering", "ripening", "harvest", "storage", "anytime"]);
export const strengthSchema = z.enum(["many-trials", "field-trials", "farm-comparisons", "expert-guidance", "farmer-reports"]);

export const practiceSchema = z.strictObject({
  id: z.string().regex(/^kn-[a-z0-9-]+$/), title: z.string().min(8).max(80), crops: z.array(crop).min(1), stages: z.array(stage).min(1),
  words: z.array(z.string()).min(4), verdict: z.enum(["works", "depends", "weak"]), answer: line, strength: strengthSchema, why: line,
  tested: z.strictObject({ in: z.enum(["ap", "similar", "elsewhere"]), note: line }),
  findings: z.array(z.strictObject({ t: z.string(), s: z.array(z.string()).min(1), size: z.string(), where: z.string(), when: z.string() })).min(1),
  steps: z.array(z.strictObject({ when: z.string(), t: z.string(), s: z.array(z.string()).min(1).optional() })).min(3),
  dont: z.array(line).min(1), risks: z.array(line).min(1), signs: z.array(line).min(1),
  cost: z.enum(["low", "medium", "high"]), costNote: line, amount: z.strictObject({ t: z.string(), s: z.array(z.string()).min(1), place: z.string() }).optional(),
  unknown: z.array(line).min(1), pesticide: z.literal(true).optional(), related: z.array(z.string()).min(1), grow: z.string().optional(),
});
export const sourceSchema = z.strictObject({
  id: z.string(), kind: z.enum(["meta-analysis", "trial", "farm-study", "survey", "review", "guideline", "report"]), title: z.string().min(10), by: z.string().min(3),
  year: z.number().int().min(1970).max(2026), in: z.string(), url: z.url({ protocol: /^https$/ }), doi: z.string().regex(/^10\.\d{4,}\//).optional(),
  licence: z.string().min(5), read: z.enum(["full text", "abstract"]), retrieved: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
});

export const ALLOWED_HOSTS: string[] = hosts.hosts;
export const hostAllowed = (url: string) => { const h = new URL(url).hostname.replace(/^www\./, ""); return ALLOWED_HOSTS.some((x) => h === x || h.endsWith(`.${x}`)); };

/** digits that are not measurements: crop variety names, and the ambulance number */
const NOT_A_FIGURE = /\bBPT 5204\b|\bDRR Dhan 58\b|\bEG 203\b|\b108\b/g;
export const hasFigure = (t: string) => /\d/.test(t.replace(NOT_A_FIGURE, ""));

/** every sentence of a card, with where it stands (for messages) */
export function linesOf(p: Practice): { at: string; t: string; s?: string[] }[] {
  return [
    { at: "answer", ...p.answer }, { at: "why", ...p.why }, { at: "tested", ...p.tested.note }, { at: "costNote", ...p.costNote },
    ...(["findings", "dont", "risks", "signs", "unknown"] as const).flatMap((k) => p[k].map((x, i) => ({ at: `${k}.${i}`, t: x.t, s: x.s }))),
    ...p.steps.map((x, i) => ({ at: `steps.${i}`, t: `${x.when}: ${x.t}`, s: x.s })),
    ...(p.amount ? [{ at: "amount", t: `${p.amount.t} ${p.amount.place}`, s: p.amount.s }] : []),
  ];
}

/** pesticide actives and common brands: a card may never carry one (names from the Insecticides Act schedule list of the backend) */
const ACTIVES = /\b(monocrotophos|chlorpyri(ph|f)os|imidacloprid|thiamethoxam|acetamiprid|fipronil|cartap|carbofuran|acephate|profenofos|quinalphos|dimethoate|cypermethrin|deltamethrin|bifenthrin|lambda|emamectin|spinetoram|spinosad|chlorantraniliprole|cyantraniliprole|flubendiamide|indoxacarb|diafenthiuron|buprofezin|pymetrozine|triflumezopyram|dinotefuran|flonicamid|mancozeb|carbendazim|hexaconazole|propiconazole|tebuconazole|azoxystrobin|captan|thiram|carboxin|metalaxyl|tricyclazole|validamycin|streptocycline|copper oxychloride|pendimethalin|pretilachlor|glyphosate|paraquat|2,4-d|butachlor|bispyribac|celphos|phosphine|malathion|dichlorvos|neem oil)\b/i;
/** an amount per area or per volume of water */
const RATE = /\d[\d.,]*\s*(ml|millilitres?|cc|g|gm|grams?|kg|litres?|l)\b\s*(\/|per|an?|in|of)\s*(\w+\s+)?(acre|hectare|ha|litres?|l|pump|tank)\b/i;

export interface Problem { id: string; at: string; why: string }
/** everything wrong with the library; an empty list means it may be shown */
export function problems(practices: Practice[], sources: Record<string, Source>): Problem[] {
  const out: Problem[] = [];
  const ids = new Set(practices.map((p) => p.id));
  for (const p of practices) {
    const bad = (at: string, why: string) => out.push({ id: p.id, at, why });
    const parsed = practiceSchema.safeParse(p);
    if (!parsed.success) for (const i of parsed.error.issues) bad(i.path.join("."), i.message);
    for (const l of linesOf(p)) {
      if (hasFigure(l.t) && !l.s?.length) bad(l.at, `figure without a source: ${l.t}`);
      for (const s of l.s ?? []) if (!sources[s]) bad(l.at, `unknown source ${s}`);
      if (ACTIVES.test(l.t)) bad(l.at, `names a pesticide: ${l.t}`);
      if (p.pesticide && RATE.test(l.t)) bad(l.at, `an amount on a card about pesticides: ${l.t}`);
      if (/—|\bleverag|\brobust|\bsynerg|\bholistic\b/i.test(l.t)) bad(l.at, `wording: ${l.t}`);
      if (/\b(guarantee|will (increase|raise|double) (your )?yield|verified by|approved by an expert|reviewed by)\b/i.test(l.t)) bad(l.at, `promise: ${l.t}`);
      if (/[\u0900-\u0D7F]/.test(l.t)) bad(l.at, "not English");
    }
    for (const r of p.related) if (!ids.has(r) || r === p.id) bad("related", `no card ${r}`);
  }
  for (const s of Object.values(sources)) {
    const bad = (why: string) => out.push({ id: s.id, at: "source", why });
    const parsed = sourceSchema.safeParse(s);
    if (!parsed.success) for (const i of parsed.error.issues) bad(`${i.path.join(".")}: ${i.message}`);
    if (!hostAllowed(s.url)) bad(`host not on the allow-list: ${s.url}`);
  }
  return out;
}
