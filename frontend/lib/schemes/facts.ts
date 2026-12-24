/**
 * Answers -> facts. Two rules keep this honest: a missing answer stays missing, and a fact that
 * follows from another answer is only set when it follows with certainty.
 */
import facts from "@/data/schemes/facts.json";
import { UNSURE, type Answers, type Facts, type FactValue, type Question } from "@/lib/schemes/types";

export const QUESTIONS = facts.questions as unknown as Question[];
const BY_ID = new Map(QUESTIONS.map((q) => [q.id, q]));
export const questionById = (id: string): Question | undefined => BY_ID.get(id);
/** the question that settles a fact */
export const questionFor = (fact: string): Question | undefined => QUESTIONS.find((q) => q.facts.includes(fact));

/** 1 cent (1/100 acre) = 40.468564224 square metres exactly, so whole cents convert without drift */
export function acresToHectares(acres: number): number {
  return (Math.round(acres * 100) * 40468564224) / 1e13;
}
export const hectaresToAcres = (ha: number) => ha / 0.40468564224;

const WHO: Record<string, [self: string, family: string]> = {
  income_tax: ["is_income_tax_payer", "family_is_income_tax_payer"],
  government_job: ["is_government_employee", "family_is_government_employee"],
  high_post: ["holds_constitutional_post", "family_holds_constitutional_post"],
  professional: ["is_registered_professional", "family_is_registered_professional"],
};
const RARE_PLAIN: Record<string, string> = { institution: "is_institutional_landholder", nri: "is_nri" };
const TENURES = ["OWNER", "TENANT", "MIXED", "FAMILY", "OWN_LET", "NONE"];

const num = (v: unknown): number | undefined => {
  const n = typeof v === "string" && v.trim() !== "" ? Number(v) : NaN;
  return Number.isFinite(n) ? n : undefined;
};
const bool = (v: unknown): boolean | undefined => (typeof v === "boolean" ? v : undefined);

/** the land the sample farm records, used only until the farmer enters their own */
export interface SampleLand { acres: number }

export function factsFrom(a: Answers, sample?: SampleLand | null): { facts: Facts; sampleFacts: string[] } {
  const f: Facts = {};
  const sampleFacts: string[] = [];
  for (const q of QUESTIONS) if (q.kind === "yesno") f[q.id] = bool(a[q.id]);
  const age = num(a.farmer_age_years);
  f.farmer_age_years = age;
  const tenure = typeof a.land_tenure === "string" && TENURES.includes(a.land_tenure) ? a.land_tenure : undefined;
  f.land_tenure = tenure;
  const owns = tenure === "OWNER" || tenure === "MIXED" || tenure === "OWN_LET";
  const since = a.land_name_since;
  if (owns && typeof since === "string" && since !== UNSURE) f.land_name_since = since;
  // an area given as an owner means nothing once the farmer says the land is not in their name
  const own = tenure && !owns ? undefined : num(a.own_land_acres);
  if (own !== undefined && own > 0) f.cultivable_land_area = acresToHectares(own);
  else if (a.own_land_acres !== UNSURE && owns && sample && sample.acres > 0) {
    f.cultivable_land_area = acresToHectares(sample.acres);
    sampleFacts.push("cultivable_land_area");
  }
  // an owner whose name is in the record has a land paper by that very fact
  if (owns) f.has_land_or_lease_paper = true;
  // answers about rented land mean nothing once the farmer rents none
  if (tenure && tenure !== "TENANT" && tenure !== "MIXED") {
    f.land_owner_agrees = f.rented_land_is_government_or_assigned = f.land_in_scheduled_area = f.is_scheduled_tribe = undefined;
  }
  for (const [id, [self, family]] of Object.entries(WHO)) {
    const v = a[id];
    if (v === "none") { f[self] = false; f[family] = false; }
    else if (v === "self") { f[self] = true; f[family] = true; }
    else if (v === "family") { f[self] = false; f[family] = true; }
  }
  for (const [id, fact] of Object.entries(RARE_PLAIN)) f[fact] = a[id] === "yes" ? true : a[id] === "none" ? false : undefined;
  return { facts: f, sampleFacts };
}

/** ids under which a question keeps its answer */
export const answerKeys = (q: Question): string[] => (q.kind === "rare" ? q.items!.map((i) => i.id) : [q.id]);
export const isAnswered = (q: Question, a: Answers) => answerKeys(q).every((k) => a[k] !== undefined);
export const isUnsure = (q: Question, a: Answers) => answerKeys(q).some((k) => a[k] === UNSURE);

/** does the question make sense given what is already known? unknown parents hold it back, wrong ones drop it */
export function applies(q: Question, a: Answers): boolean {
  return Object.entries(q.onlyIf ?? {}).every(([k, vs]) => vs.includes(a[k] as FactValue));
}

/** every answer the farmer could give, used to see what a question would settle */
export function possibleAnswers(q: Question): Answers[] {
  switch (q.kind) {
    case "yesno": return [{ [q.id]: true }, { [q.id]: false }];
    case "choice": return q.options!.map((o) => ({ [q.id]: o.value }));
    case "who": return ["none", "self", "family"].map((v) => ({ [q.id]: v }));
    case "rare": return [Object.fromEntries(q.items!.map((i) => [i.id, "none"])), ...q.items!.map((i) => ({ ...Object.fromEntries(q.items!.map((x) => [x.id, "none"])), [i.id]: i.who ? "self" : "yes" }))];
    case "number": return (q.unit === "years" ? ["17", "30", "50", "71"] : ["1", "10"]).map((v) => ({ [q.id]: v }));
  }
}

/** checks an answer that comes from outside the page (saved data, the assistant). null = not a valid answer. */
export function parseAnswer(id: string, value: unknown): { key: string; value: string | boolean } | null {
  const item = QUESTIONS.flatMap((q) => q.items ?? []).find((i) => i.id === id);
  if (item) {
    const ok = item.who ? ["none", "self", "family", UNSURE] : ["none", "yes", UNSURE];
    return typeof value === "string" && ok.includes(value) ? { key: id, value } : null;
  }
  const q = BY_ID.get(id);
  if (!q || q.kind === "rare") return null;
  if (value === UNSURE) return { key: id, value: UNSURE };
  if (q.kind === "yesno") {
    const b = value === true || value === "true" || value === "yes" ? true : value === false || value === "false" || value === "no" ? false : null;
    return b === null ? null : { key: id, value: b };
  }
  if (q.kind === "number") {
    const n = typeof value === "number" ? value : num(value);
    if (n === undefined || n < q.min! || n > q.max!) return null;
    return { key: id, value: String(q.step === 1 ? Math.floor(n) : Math.round(n * 100) / 100) };
  }
  const ok = q.kind === "who" ? ["none", "self", "family"] : q.options!.map((o) => o.value);
  return typeof value === "string" && ok.includes(value) ? { key: id, value } : null;
}

/** drops anything saved by an older version of the page that is no longer a valid answer */
export function cleanAnswers(raw: Record<string, unknown> | undefined): Answers {
  const out: Answers = {};
  for (const [k, v] of Object.entries(raw ?? {})) { const p = parseAnswer(k, v); if (p) out[p.key] = p.value; }
  return out;
}

export const PRIVATE = "answered-on-phone";
const SENSITIVE = new Set(QUESTIONS.filter((q) => q.sensitive || q.kind === "rare").flatMap(answerKeys));
export const isPrivate = (key: string) => SENSITIVE.has(key);
/** what may leave the phone when the farmer asks the assistant: never the private answers themselves */
export function shareable(a: Answers): Record<string, string | boolean> {
  return Object.fromEntries(Object.entries(a).filter(([, v]) => v !== undefined).map(([k, v]) => [k, SENSITIVE.has(k) ? PRIVATE : v!]));
}
