/**
 * Grow for the assistant: builds the suggestion engine's facts for a sample field on the server
 * (mirroring `factsFor` in lib/data/grow.ts, which is a client hook module) and shrinks the
 * engine's answer to a small JSON summary the chat model can read in a few hundred tokens.
 */
import * as farm from "@/lib/demo/farm";
import { FIELD_EXTRA, NEW_FIELD, soilTestFor } from "@/lib/demo/grow";
import { lt, type Field, type LText } from "@/lib/demo/types";
import { advise, pairFit } from "@/lib/grow/engine";
import { yearPlansFor } from "@/lib/grow/sequence";
import { CROPS } from "@/lib/grow/crops";
import { PRACTICES } from "@/lib/grow/practices";
import type { Advice, CropId, FieldState, GrowFacts, Practice, Reason, StageKey, Suggestion, When } from "@/lib/grow/types";

export const GROW_PAGE = "/app/farm/grow";

/** facts the sample fields do not record; the Grow page asks the farmer to confirm them */
const ASSUMED_FACTS = ["zone", "waterSure", "drainage", "budget", "labour", "animalsOk"] as const;

/** "2026-12-25 Friday; Sat 2026-12-26, Sun 2026-12-27 ..." so that "on Monday" is looked up, not worked out */
export function weekAhead(now = new Date()): string {
  const name = (at: number, weekday: "long" | "short") => new Intl.DateTimeFormat("en-IN", { weekday, timeZone: "Asia/Kolkata" }).format(at);
  const t = Number(now), days = Array.from({ length: 7 }, (_, i) => t + (i + 1) * 86_400_000);
  return `${todayIST(now)} ${name(t, "long")}; ${days.map((x) => `${name(x, "short")} ${todayIST(new Date(x))}`).join(", ")}`;
}
/** today's calendar date in India (same as todayIST in lib/data/grow.ts) */
export function todayIST(now = new Date()): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kolkata", year: "numeric", month: "2-digit", day: "2-digit" }).format(now);
}

const STAGES: StageKey[] = ["fallow", "nursery", "transplanting", "sown", "tillering", "panicle", "flowering", "grain-fill", "mature", "harvested"];
const en = (t: LText | undefined) => lt(t, "en");

function cropIdOfField(name: string | undefined): CropId | null {
  if (!name) return null;
  const n = name.toLowerCase();
  return (Object.keys(CROPS) as CropId[]).find((id) => n.startsWith(CROPS[id].name.en.toLowerCase().split(" ")[0]!)) ?? null;
}

/** the engine's facts for one sample field (null for an id that is not a sample field) */
export function growFactsForField(fieldId: string, today: string): GrowFacts | null {
  const field: Field | undefined = farm.FIELDS.find((f) => f.id === fieldId);
  if (!field) return null;
  const extra = FIELD_EXTRA[field.id] ?? NEW_FIELD;
  const crop = cropIdOfField(field.crop?.en);
  const planted = field.transplantDate ?? field.sowDate;
  const stage = (STAGES as string[]).includes(field.stage) ? (field.stage as StageKey) : "sown";
  const state: FieldState = crop && planted && stage !== "harvested"
    ? { kind: "crop", crop, stage, plantedOn: planted, variety: field.variety?.en }
    : { kind: "empty", readyFrom: today, previous: crop ?? extra.previous };
  return {
    fieldId: field.id, fieldName: field.name, areaAcres: field.areaAcres, district: extra.district, zone: extra.zone, soil: extra.soil,
    water: extra.water, waterSure: extra.waterSure, drainage: extra.drainage, state, budget: extra.budget, labour: extra.labour,
    recentSprays: extra.recentSprays, animalsOk: extra.animalsOk, soilTest: soilTestFor(field.id),
  };
}

// ------------------------------------------------------------------ crop names
const squash = (s: string) => s.toLowerCase().replace(/[^a-z]/g, "");
const CROP_ALIASES: Record<string, CropId> = {
  rice: "paddy", vari: "paddy", urad: "blackgram", minumulu: "blackgram", moong: "greengram", mung: "greengram", pesalu: "greengram",
  pigeonpea: "redgram", tur: "redgram", toor: "redgram", arhar: "redgram", kandulu: "redgram", chickpea: "bengalgram", chana: "bengalgram",
  senagalu: "bengalgram", peanut: "groundnut", verusenaga: "groundnut", corn: "maize", jowar: "sorghum", jonna: "sorghum",
  gingelly: "sesame", til: "sesame", nuvvulu: "sesame", chili: "chilli", mirchi: "chilli", mirapa: "chilli", bhendi: "okra",
  bhindi: "okra", ladiesfinger: "okra", banti: "marigold", palm: "oilpalm", oilpalm: "oilpalm", greenmanure: "dhaincha",
};

/** a crop id from an id, an English name ("Black gram"), its bracketed name ("urad") or a common alias */
export function resolveCrop(raw: unknown): CropId | null {
  if (typeof raw !== "string" || !raw.trim()) return null;
  const q = squash(raw);
  if (!q) return null;
  for (const id of Object.keys(CROPS) as CropId[]) {
    const name = CROPS[id].name.en;
    const base = squash(name.replace(/\(.*\)/, ""));
    const paren = squash(name.match(/\((.*)\)/)?.[1] ?? "");
    if (q === id || q === base || (paren && q === paren) || q === squash(name)) return id;
  }
  return CROP_ALIASES[q] ?? null;
}

/** the first crop a sentence names: "what goes well beside black gram" */
export function cropIn(text: string): CropId | null {
  const w = text.toLowerCase().split(/[^a-z]+/).filter(Boolean);
  for (let i = 0; i < w.length; i++) { const two = resolveCrop(`${w[i]} ${w[i + 1] ?? ""}`) ?? resolveCrop(w[i]!); if (two) return two; }
  return null;
}
/** every system in the records that puts another crop beside this one, whichever field it is asked for */
export function besideCrop(crop: CropId) {
  return { crop: cropName(crop), systems: PRACTICES.filter((p) => p.hosts.includes(crop) && p.adds.crops?.length).map((p) => ({ title: en(p.title), adds: p.adds.crops!.map(cropName), evidence: p.evidence, origin: en(p.origin.where) })) };
}
/** What to grow in the records' own words, for when the model named a crop that is in none of them. */
export function sayGrow(results: string[]): string {
  for (const text of results) {
    let r: { beside?: ReturnType<typeof besideCrop>; fields?: { name: string; topNow: string | null; topPlant: string | null; nextPlan: string | null }[] };
    try { r = JSON.parse(text); } catch { continue; }
    if (r?.beside) return r.beside.systems.length ? `Our records have these beside ${r.beside.crop.toLowerCase()}:\n${r.beside.systems.slice(0, 4).map((x) => `- ${x.title}`).join("\n")}\nThe Grow more page shows the proof for each and whether it fits your field.` : `Our records have no tested crop to put beside ${r.beside.crop.toLowerCase()}, so I will not guess one. The Grow more page shows what fits your fields.`;
    if (r?.fields) return `This is what fits your fields:\n${r.fields.map((f) => `- ${f.name}: ${f.topNow ?? f.topPlant ?? f.nextPlan ?? "nothing new now"}`).join("\n")}\nThe Grow more page shows the reasons.`;
  }
  return "I can only name what is in our records. The Grow more page shows what fits your fields, with the reasons.";
}

// ------------------------------------------------------------------ compact summaries
const texts = (rs: Reason[], n: number) => rs.slice(0, n).map((r) => en(r.text));

function whenText(w: When): string {
  switch (w.kind) {
    case "now": return w.until ? `now, until ${w.until}` : "now";
    case "soon": return `from ${w.from}`;
    case "next": return `next crop, from ${w.from}`;
    default: return "window missed this season";
  }
}

function brief(s: Suggestion) {
  return {
    id: s.practice.id,
    title: en(s.practice.title),
    when: whenText(s.when),
    reasons: texts(s.fit, 2),
    ...(s.cautions[0] ? { caution: en(s.cautions[0].text) } : {}),
    evidence: s.practice.evidence,
    origin: en(s.practice.origin.where),
  };
}

const cropName = (id: CropId) => CROPS[id].name.en;

/** the engine's answer for one field, cut to what a chat reply needs */
export function summariseAdvice(a: Advice, about?: string) {
  const f = a.facts;
  const crop = f.state.kind === "crop" ? f.state.crop : null;
  const summary = {
    field: {
      id: f.fieldId,
      name: en(f.fieldName),
      areaAcres: f.areaAcres,
      crop: crop ? cropName(crop) : null,
      stage: f.state.kind === "crop" ? f.state.stage : "empty",
      ...(f.state.kind === "crop" ? { plantedOn: f.state.plantedOn } : {}),
      zone: f.zone, soil: f.soil, water: f.water, waterSure: f.waterSure, drainage: f.drainage,
    },
    mode: a.mode,
    ...(a.freeFrom ? { fieldFreeFrom: a.freeFrom } : {}),
    ...(a.crop ? { cropNow: {
      day: a.crop.day, ofAboutDays: a.crop.cal.days, variety: a.crop.variety, stage: a.crop.stage, readyAround: a.crop.cal.end,
      nextCritical: a.crop.next ? { name: a.crop.next.name, from: a.crop.next.from, to: a.crop.next.to, why: a.crop.next.why } : null,
      waterStillNeededMm: a.crop.water ? { normalYear: a.crop.water.needMm, dryYear: a.crop.water.needDryMm } : null,
      watch: texts([...a.crop.outlook, ...a.crop.risks], 3),
    } } : {}),
    now: a.now.slice(0, 3).map(brief),
    planAhead: a.later.slice(0, 3).map((s) => ({ id: s.practice.id, title: en(s.practice.title), when: whenText(s.when), evidence: s.practice.evidence, origin: en(s.practice.origin.where) })),
    plantPlans: a.plant.slice(0, 3).map((p) => ({
      crop: cropName(p.crop),
      sowWindow: `${p.sowFrom} to ${p.sowTo}`,
      harvestBy: `${p.harvestBy[0]} to ${p.harvestBy[1]}`,
      testedPartner: p.with ? en(p.with.practice.title) : null,
      ...(!p.with && p.traitPair ? { traitPartnerUntested: cropName(p.traitPair.a === p.crop ? p.traitPair.b : p.traitPair.a) } : {}),
      reason: texts(p.fit, 1)[0] ?? null,
      ...(p.climate?.water ? { irrigationMm: { normalYear: p.climate.water.needMm, dryYear: p.climate.water.needDryMm }, rainCoversPct: p.climate.coverPct } : {}),
      ...(p.climate?.heatAtFlower != null ? { highsAtFloweringC: p.climate.heatAtFlower, heatLimitC: p.climate.heatLimit } : {}),
      cautions: texts(p.cautions, 2),
      ...(p.varieties?.length ? { apVarieties: p.varieties.map((v) => `${v.name} (${v.days[0]}–${v.days[1]} d)`) } : {}),
      ...(p.money ? { moneyPerAcreRs: { price: p.money.price ? `${p.money.price.label} Rs ${p.money.price.rsPerQuintal}/q` : null, yieldQ: p.money.yieldQPerAcre, gross: p.money.grossRs, costA2fl: p.money.costA2flRs, marginA2fl: p.money.marginA2flRs, marginC2: p.money.marginC2Rs, breakEvenPriceRsPerQ: p.money.breakEvenRsPerQ, costC2: p.money.costC2Rs, note: "AP state average yield and published cost (CACP projected, or a DES/ANGRAU cost study); not this field's own numbers" } } : {}),
    })),
    ...(a.plantBlocked.length ? { cropsBlocked: { count: a.plantBlocked.length, items: a.plantBlocked.slice(0, 3).map((b) => ({ crop: cropName(b.crop), reason: texts(b.reasons, 1)[0] ?? null })) } } : {}),
    conflicts: a.conflicts.map((c) => en(c.why)),
    leftOut: {
      count: a.notHere.length,
      items: a.notHere.slice(0, 6).map((n) => ({ title: en(n.practice.title), reason: texts(n.reasons, 1)[0] ?? null })),
    },
    ...(about ? { asked: aboutPractice(a, about) } : {}),
    assumedFacts: [...ASSUMED_FACTS],
    page: GROW_PAGE,
    note: `${a.assumptions.map(en).join(" ")} Zone, water certainty, drainage, budget, labour and animals are starting guesses the farmer can correct on the Grow page. Rules come from a fixed reviewed knowledge base with sources on each card.`,
  };
  return summary;
}

/** what the farmer asked about ("fish", "ducks", "azolla"): where it stands for this field */
function aboutPractice(a: Advice, about: string) {
  const words = about.toLowerCase().split(/[^a-z]+/).filter((w) => w.length >= 3).map((w) => w.replace(/(es|s)$/, ""));
  if (!words.length) return [];
  const hay = (p: Practice) => `${p.id} ${en(p.title)} ${en(p.gist)} ${en(p.adds.other)} ${(p.adds.crops ?? []).join(" ")}`.toLowerCase();
  const hits = (p: Practice) => words.some((w) => hay(p).includes(w));
  const out: Record<string, unknown>[] = [];
  for (const s of a.now) if (hits(s.practice)) out.push({ ...brief(s), status: "fits now" });
  for (const s of a.later) if (hits(s.practice)) out.push({ ...brief(s), status: "fits later" });
  for (const n of a.notHere) if (hits(n.practice)) {
    out.push({ id: n.practice.id, title: en(n.practice.title), status: "not on this field", reasons: texts(n.reasons, 2), evidence: n.practice.evidence, origin: en(n.practice.origin.where), ...(n.practice.legal ? { legal: en(n.practice.legal) } : {}) });
  }
  if (!out.length) {
    const known = PRACTICES.filter(hits);
    if (known.length) return known.slice(0, 2).map((p) => ({ id: p.id, title: en(p.title), status: "not for this crop or stage", hostCrops: p.hosts.map(cropName) }));
  }
  return out.slice(0, 3);
}

/** suggestions for one sample field; null when the id is not a sample field */
export function growSummaryForField(fieldId: string, today: string, about?: string) {
  const facts = growFactsForField(fieldId, today);
  if (!facts) return null;
  const a = advise(facts, today);
  const year = yearPlansFor(a, today).slice(0, 2).map((y) => ({
    sequence: y.steps.map((s) => `${cropName(s.crop)} (sow ${s.sowFrom}, harvest by ${s.harvestBy[1]})`).join(" then "),
    croppedMonths: y.coveredMonths, irrigationMm: y.irrigationMm, marginOverPaidCostRsPerAcre: y.marginA2flRs, why: y.why.map(en),
  }));
  return { ...summariseAdvice(a, about), nextTwelveMonths: year };
}

/** one line per field, for "what can I grow?" with no field named */
export function growOverview(fieldIds: string[], today: string) {
  return fieldIds.flatMap((id) => {
    const facts = growFactsForField(id, today);
    if (!facts) return [];
    const a = advise(facts, today);
    return [{
      id,
      name: en(facts.fieldName),
      crop: facts.state.kind === "crop" ? cropName(facts.state.crop) : null,
      mode: a.mode,
      topNow: a.now[0] ? en(a.now[0].practice.title) : null,
      topPlant: a.plant[0] ? `${cropName(a.plant[0].crop)} (sow ${a.plant[0].sowFrom} to ${a.plant[0].sowTo})` : null,
      nextPlan: a.later[0] ? `${en(a.later[0].practice.title)} (${whenText(a.later[0].when)})` : null,
    }];
  });
}

/** two crops side by side, with a tested system that joins them if the knowledge base has one */
export function cropPairSummary(a: CropId, b: CropId) {
  const fit = pairFit(a, b);
  const tested = PRACTICES.filter((p) => (p.hosts.includes(a) && p.adds.crops?.includes(b)) || (p.hosts.includes(b) && p.adds.crops?.includes(a)))
    .slice(0, 2)
    .map((p) => ({ id: p.id, title: en(p.title), kind: p.kind, evidence: p.evidence, origin: en(p.origin.where) }));
  return {
    a: cropName(a),
    b: cropName(b),
    verdict: fit.verdict,
    score: fit.score,
    reasons: fit.reasons.slice(0, 5).map((r) => ({ tone: r.tone, text: en(r.text) })),
    testedSystems: tested,
    page: GROW_PAGE,
    note: tested.length
      ? "Verdict from plant traits; the tested system above has field results and sources on the Grow page."
      : "Verdict from plant traits only (family, height, roots, water, pests); no tested system for this pair in the knowledge base.",
  };
}
