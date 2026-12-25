/**
 * The Grow engine: field facts + date in, ranked and explained suggestions out. Pure and
 * deterministic (no clock, no randomness), so the backend can run the same rules later.
 *
 * Order of work for one field:
 *  1. mode: empty, growing, or ending (crop at grain fill or mature: the field frees up soon);
 *  2. for the crop in the field: every practice written for that crop is checked against the
 *     field's needs (hard stops), timed against the crop's age (now / soon / next season), scored;
 *  3. for an empty or ending field: crops whose sowing window opens in the next 30 days are checked
 *     against soil, water, drainage and the previous crop, and each gets its best tested companion;
 *  4. clashes between suggested practices are listed (fish need water that AWD takes away).
 */
import type { LText } from "@/lib/demo/types";
import { CROPS, MAIN_CROPS } from "./crops";
import { BRAND_ACTIVE, PRACTICES, PRACTICE_BY_ID } from "./practices";
import { ZONES } from "./zones";
import { calendar, climateRisks, outlookRisks, soilTestRisks, stageWord, waterBudget, type Job, type Normals } from "./climate";
import { agroOf, CLIMATE_SOURCE, normalsFor } from "./agro-data";
import { moneyFor } from "./economics";
import { fieldDaysOf, findVariety, varietiesFor } from "./varieties";
import type {
  Advice, Conflict, Crop, CropId, CropNow, GrowFacts, NotHere, PairFit, Practice, PlantPlan, Reason, Season, Soil, SowWindow, Suggestion, When, Zone,
} from "./types";

// ------------------------------------------------------------------ dates (ISO yyyy-mm-dd, calendar days)
const DAY = 86_400_000;
const toMs = (iso: string) => Date.UTC(+iso.slice(0, 4), +iso.slice(5, 7) - 1, +iso.slice(8, 10));
export const addDays = (iso: string, n: number) => new Date(toMs(iso) + n * DAY).toISOString().slice(0, 10);
export const daysBetween = (a: string, b: string) => Math.round((toMs(b) - toMs(a)) / DAY);
const md = (iso: string) => iso.slice(5, 10);

const windowApplies = (w: SowWindow, zone: Zone) => !w.zones || w.zones.includes(zone);
/** is the date inside the month-day window (which may wrap the new year)? */
export function inWindow(iso: string, w: SowWindow): boolean {
  const d = md(iso);
  return w.from <= w.to ? d >= w.from && d <= w.to : d >= w.from || d <= w.to;
}
/** the window's end date for a date that is inside it */
function windowEnd(iso: string, w: SowWindow): string {
  const y = +iso.slice(0, 4);
  const sameYear = `${y}-${w.to}`;
  return sameYear >= iso ? sameYear : `${y + 1}-${w.to}`;
}
/** the first day on or after `iso` that a window is open */
export function nextOpen(iso: string, w: SowWindow): string {
  if (inWindow(iso, w)) return iso;
  const y = +iso.slice(0, 4);
  const thisYear = `${y}-${w.from}`;
  return thisYear > iso ? thisYear : `${y + 1}-${w.from}`;
}
const cropWindows = (c: Crop, zone: Zone) => c.windows.filter((w) => windowApplies(w, zone));
/** the soonest sowing opening of a crop in a zone, on or after a date */
function nextSowing(c: Crop, zone: Zone, after: string): { from: string; w: SowWindow } | null {
  let best: { from: string; w: SowWindow } | null = null;
  for (const w of cropWindows(c, zone)) {
    const from = nextOpen(after, w);
    if (!best || from < best.from) best = { from, w };
  }
  return best;
}
const sowableOn = (c: Crop, zone: Zone, iso: string) => cropWindows(c, zone).some((w) => inWindow(iso, w));
/** do two crops ever have a sowing window open on the same day (any zone)? */
function shareASeason(a: Crop, b: Crop): boolean {
  for (let d = "2027-01-01"; d <= "2027-12-31"; d = addDays(d, 2)) if (a.windows.some((w) => inWindow(d, w)) && b.windows.some((w) => inWindow(d, w))) return true;
  return false;
}
export const isIsoDate = (v: unknown): v is string => typeof v === "string" && /^\d{4}-\d{2}-\d{2}$/.test(v) && !Number.isNaN(toMs(v)) && new Date(toMs(v)).toISOString().slice(0, 10) === v;
/** the date the crop went into the main field: for a nursery, transplanting is about 25 days after sowing it */
const anchorOf = (st: { stage: string; plantedOn: string }) => (st.stage === "nursery" ? addDays(st.plantedOn, 25) : st.plantedOn);
/** does a recorded spray match a list of active ingredients (by name or by a known brand)? */
export function spraysHit(sprays: string[], list: string[]): string[] {
  return sprays.filter((raw) => {
    const s = raw.toLowerCase();
    const active = Object.entries(BRAND_ACTIVE).filter(([brand]) => new RegExp(`\\b${brand}\\b`).test(s)).map(([, a]) => a);
    return list.some((t) => s.includes(t) || active.includes(t));
  });
}
/**
 * Crops each zone grows most in each season (ANGRAU zone profiles; a ranking aid, not a rule).
 * Without it, scoring by water need alone would hide a zone's main crop and its tested partners.
 */
const MAJOR: Record<Zone, Partial<Record<Season, CropId[]>>> = {
  "north-coastal": { kharif: ["paddy", "sugarcane", "groundnut"], rabi: ["blackgram", "greengram", "groundnut", "maize"], summer: ["sesame", "greengram"] },
  godavari: { kharif: ["paddy"], rabi: ["paddy", "blackgram", "greengram", "maize"], summer: ["blackgram", "greengram", "sesame"] },
  krishna: { kharif: ["paddy", "cotton", "chilli", "redgram"], rabi: ["blackgram", "greengram", "maize", "bengalgram", "paddy"], summer: ["greengram", "sesame"] },
  southern: { kharif: ["groundnut", "sugarcane"], rabi: ["paddy", "groundnut", "blackgram"], summer: ["greengram", "sesame"] },
  "scarce-rainfall": { kharif: ["groundnut", "redgram", "cotton", "castor", "onion", "sorghum", "maize"], rabi: ["bengalgram", "sorghum", "sunflower", "coriander"] },
  "high-altitude": { kharif: ["paddy", "maize", "redgram"], rabi: ["greengram", "blackgram"] },
};

// ------------------------------------------------------------------ words
const SOIL_WORD: Record<Soil, string> = { clay: "clay", black: "black cotton", "red-sandy": "red sandy", loam: "loam", sandy: "sandy", saline: "saline" };
const WATER_WORD = { canal: "canal", borewell: "borewell", tank: "tank", rainfed: "rain-fed" } as const;
const en = (s: string): LText => ({ en: s });
const plus = (s: string): Reason => ({ tone: "plus", text: en(s) });
const minus = (s: string): Reason => ({ tone: "minus", text: en(s) });
const stop = (s: string): Reason => ({ tone: "stop", text: en(s) });
const nameOf = (id: CropId) => CROPS[id].name.en;
const short = (id: CropId) => nameOf(id).replace(/\s*\(.*\)$/, "").toLowerCase();

// ------------------------------------------------------------------ pair check (plant traits)
const HEIGHT = { low: 0, mid: 1, tall: 2 } as const;
const ROOT = { shallow: 0, medium: 1, deep: 2 } as const;
const PEST_WORD: Record<string, string> = {
  "whitefly-virus": "whitefly and the viruses it spreads", helicoverpa: "pod and fruit borer (Helicoverpa)", spodoptera: "tobacco caterpillar (Spodoptera)",
  "fall-armyworm": "fall armyworm", thrips: "thrips", "stem-borer": "stem borers", wilt: "wilt", nematode: "root-knot nematode",
};

/**
 * How well two crops grow in the same field at the same time, from their traits alone.
 * It explains a pairing; it is not a field trial. Tested systems in PRACTICES outrank it.
 */
export function pairFit(a: CropId, b: CropId): PairFit {
  const A = CROPS[a], B = CROPS[b];
  const reasons: Reason[] = [];
  let score = 0;
  if (a === b) return { a, b, score: -9, verdict: "no", reasons: [stop("The same crop twice is not a pair.")] };
  // standing paddy water: only crops that tolerate waterlogging can share the field
  const wet = A.water === "high" && A.waterlog === "tolerant" ? A : B.water === "high" && B.waterlog === "tolerant" ? B : null;
  if (wet) {
    const dry = wet === A ? B : A;
    if (dry.waterlog !== "tolerant") {
      reasons.push(stop(`${wet.name.en} stands in water; ${dry.name.en.toLowerCase()} cannot. Only the bunds can hold both.`));
      return { a, b, score: -9, verdict: "no", reasons };
    }
  }
  if (!A.perennial && !B.perennial && !shareASeason(A, B)) {
    reasons.push(stop(`${A.name.en} and ${B.name.en.toLowerCase()} are not sown in the same season, so they cannot grow side by side.`));
    return { a, b, score: -9, verdict: "no", reasons };
  }
  if (A.perennial !== B.perennial && !(A.shade === "tolerant" || B.shade === "tolerant")) {
    reasons.push(minus("One is a tree crop: the other must take its shade for years."));
    score -= 2;
  }
  if (A.fixesN !== B.fixesN) { reasons.push(plus(`${(A.fixesN ? A : B).name.en} fixes nitrogen from the air; ${short(A.fixesN ? b : a)} can use what it leaves.`)); score += 2; }
  const dh = Math.abs(HEIGHT[A.height] - HEIGHT[B.height]);
  if (dh === 2) { reasons.push(plus("One grows tall, the other low: they take light at two levels.")); score += 2; }
  else if (dh === 1) { reasons.push(plus("Different heights: some sharing of light.")); score += 1; }
  else if (A.height === "tall") { reasons.push(minus("Both grow tall and compete for light.")); score -= 2; }
  if (A.root !== B.root) { reasons.push(plus("Roots reach different depths, so they share less water and food.")); score += Math.abs(ROOT[A.root] - ROOT[B.root]); }
  const da = (A.days[0] + A.days[1]) / 2, db = (B.days[0] + B.days[1]) / 2;
  if (!A.perennial && !B.perennial) {
    if (Math.abs(da - db) >= 30) { reasons.push(plus(`${(da < db ? A : B).name.en} is harvested about ${Math.round(Math.abs(da - db) / 10) * 10} days earlier and frees the space.`)); score += 1; }
    else if (A.height === "tall" && B.height === "tall") score -= 1;
  }
  // legumes of different shape and duration are a classic pairing (groundnut with red gram), so a milder penalty
  if (A.family === B.family) { reasons.push(minus("Same plant family: some diseases and pests move between them.")); score -= A.family === "fabaceae" ? 1 : 2; }
  const shared = A.pests.filter((p) => B.pests.includes(p));
  if (shared.length) {
    reasons.push(minus(`Both host ${shared.map((p) => PEST_WORD[p]).join(" and ")}.`));
    score -= Math.min(2, shared.length);
  }
  const W = { low: 0, medium: 1, high: 2 } as const;
  if (Math.abs(W[A.water] - W[B.water]) === 2) { reasons.push(minus("Very different water needs: one will be over- or under-watered.")); score -= 2; }
  const soilsShared = A.soils.filter((s) => B.soils.includes(s));
  if (!soilsShared.length) { reasons.push(minus("No soil suits both.")); score -= 2; }
  // a tested system outranks the trait score
  const tested = PRACTICES.find((p) => p.kind !== "adapted" && ((p.hosts.includes(a) && p.adds.crops?.includes(b)) || (p.hosts.includes(b) && p.adds.crops?.includes(a))));
  if (tested) { reasons.unshift(plus(`A tested system: “${tested.title.en}”. Its card has the layout and sources.`)); score = Math.max(score, 4); }
  const verdict = score >= 4 ? "good" : score >= 1 ? "can-work" : "poor";
  return { a, b, score, verdict, reasons };
}

// ------------------------------------------------------------------ needs (hard stops and soft cautions)
function checkNeeds(p: Practice, f: GrowFacts, forNow: boolean, today: string): { fit: Reason[]; cautions: Reason[]; stops: Reason[] } {
  const fit: Reason[] = [], cautions: Reason[] = [], stops: Reason[] = [];
  const n = p.needs;
  if (n.zones) {
    if (n.zones.includes(f.zone)) fit.push(plus(`Recommended for the ${ZONES[f.zone].name.en} zone.`));
    else stops.push(stop(`Developed for the ${n.zones.map((z) => ZONES[z].name.en).join(", ")} zone${n.zones.length > 1 ? "s" : ""}, not ${ZONES[f.zone].name.en}.`));
  }
  if (n.soils) {
    if (n.soils.includes(f.soil)) fit.push(plus(`Suits your ${SOIL_WORD[f.soil]} soil.`));
    else stops.push(stop(`Needs ${n.soils.map((s) => SOIL_WORD[s]).join(", ")} soil; yours is ${SOIL_WORD[f.soil]}.`));
  }
  if (n.water && !n.water.includes(f.water)) stops.push(stop(`Needs irrigation (${n.water.map((w) => WATER_WORD[w]).join(", ")}); this field is ${WATER_WORD[f.water]}.`));
  if (n.waterSure) {
    if (n.waterSure.includes(f.waterSure)) { if (f.waterSure === "assured") fit.push(plus("Your water is assured for the whole crop.")); }
    else stops.push(stop(f.waterSure === "none" ? "Needs water through the whole crop; this field has none." : "Needs water you can count on for the whole crop; yours is limited."));
  }
  if (n.drainage && !n.drainage.includes(f.drainage)) {
    stops.push(stop(f.drainage === "waterlogs" ? "Your field waterlogs, and this needs one that drains." : f.drainage === "drains-fast" ? "Your field drains too fast to hold standing water." : "Needs land that stands under water for months."));
  }
  if (n.minAcres && f.areaAcres < n.minAcres) stops.push(stop(`Needs at least ${n.minAcres} acre; this field is ${f.areaAcres} acre.`));
  if (n.animals && !f.animalsOk) stops.push(stop("Needs animals cared for every day, and you said the farm keeps none. Change that if you can."));
  if (n.capital === "high" && f.budget === "low") cautions.push(minus("Costs money up front; look for the subsidy first."));
  if (n.capital === "medium" && f.budget === "low") cautions.push(minus("Needs some money up front."));
  if (n.labour === "high" && f.labour === "family") cautions.push(minus("Needs more hands than family labour usually gives."));
  if (n.noSprays) {
    const hit = spraysHit(f.recentSprays, n.noSprays);
    const who = n.sprayHarms ?? "fish";
    if (hit.length && forNow) stops.push(stop(`${hit.join(", ")} was sprayed here in the last 30 days, and it harms ${who}. Not on this crop.`));
    else if (hit.length) cautions.push(minus(`${hit.join(", ")} was sprayed here this season. It harms ${who}: choose products safe for ${who} next time.`));
  }
  if (n.hostAgeYears && f.state.kind === "crop") {
    const min = n.hostAgeYears[f.state.crop];
    const age = daysBetween(f.state.plantedOn, today) / 365;
    if (min && age < min) stops.push(stop(`Needs shade from adult palms, at least ${min} years old; yours are about ${Math.max(0, Math.floor(age))}. From ${addDays(f.state.plantedOn, Math.ceil(min * 365)).slice(0, 4)}.`));
  }
  if (n.longTerm && f.tenant) cautions.push(minus("You lease this field: agree it with the landowner first. It pays back over years, and subsidies usually need the owner's papers."));
  if (n.capital === "none" || n.capital === "low") fit.push(plus(n.capital === "none" ? "Costs almost nothing." : "Low cost to start."));
  return { fit, cautions, stops };
}

const EVIDENCE_WEIGHT = { "ap-recommended": 3, "india-trials": 2.5, "abroad-proven": 2, mixed: 1.25, traditional: 1.25 } as const;
function scoreOf(p: Practice, fit: Reason[], cautions: Reason[], when: When): number {
  const c = p.changes;
  const value = c.yield * 1.2 + c.extra + 0.5 * (c.water + c.risk + c.labour + c.cost);
  const timing = when.kind === "now" ? 1.5 : when.kind === "soon" ? 1 : 0;
  return Math.round((EVIDENCE_WEIGHT[p.evidence] + value + 0.4 * fit.length - 0.8 * cautions.length + timing) * 10) / 10;
}

// ------------------------------------------------------------------ timing against the crop in the field
/** the crop's days in the field: its variety's duration when the variety is known, else the crop's range */
export function cropDays(st: { crop: CropId; variety?: string; plantedOn?: string }): [number, number] {
  const v = findVariety(st.crop, st.variety, st.plantedOn ? seasonOn(st.plantedOn) : undefined);
  return v ? fieldDaysOf(v) : CROPS[st.crop].days;
}
const seasonOn = (iso: string): Season => { const m = md(iso); return m >= "06-01" && m <= "09-30" ? "kharif" : m >= "10-01" || m <= "01-31" ? "rabi" : "summer"; };
/** expected harvest window of the crop in the field */
export function harvestWindow(f: GrowFacts): [string, string] | null {
  if (f.state.kind !== "crop") return null;
  const c = CROPS[f.state.crop];
  if (c.perennial) return null;
  const at = anchorOf(f.state);
  const d = cropDays(f.state);
  return [addDays(at, d[0]), addDays(at, d[1])];
}

/** when the field is expected to be free: a ripe crop in about a week, grain fill in about three */
export function freeFromOf(f: GrowFacts, today: string): string | null {
  if (f.state.kind !== "crop") return today;
  const hw = harvestWindow(f);
  if (!hw) return null;
  if (f.state.stage === "harvested") return today;
  if (f.state.stage === "mature") return addDays(today, 7);
  if (f.state.stage === "grain-fill") return hw[0] > addDays(today, 14) ? hw[0] : addDays(today, 21);
  return hw[0] > today ? hw[0] : addDays(today, 14);
}

/** the next planting of the host crop after this one is harvested */
function nextPlanting(host: CropId, f: GrowFacts, today: string, companions: CropId[] = []): string | null {
  // the field is free once this crop is off: never before today, and a ripe crop still needs about a week
  const s0 = f.state.kind === "crop" ? f.state : null;
  const hw = harvestWindow(f);
  let start = hw && hw[0] > today ? hw[0] : today;
  if (s0 && (s0.stage === "mature" || s0.stage === "grain-fill")) { const ripe = addDays(today, s0.stage === "mature" ? 7 : 21); if (ripe > start) start = ripe; }
  const c = CROPS[host];
  // walk forward over the host's windows until the companions can be sown then too (max 2 years)
  let probe = start;
  for (let i = 0; i < 8; i++) {
    const s = nextSowing(c, f.zone, probe);
    if (!s) return null;
    // the added crops are alternatives (onion, green gram or coriander): one of them must fit
    if (!companions.length || companions.some((k) => sowableOn(CROPS[k], f.zone, s.from) || sowableOn(CROPS[k], f.zone, addDays(s.from, 10)))) return s.from;
    probe = addDays(windowEnd(s.from, s.w), 1);
  }
  return null;
}

/** the first date a relay can go in on a later crop of `host`: planting anywhere in a window, any duration */
function nextRelay(host: CropId, zone: Zone, after: string, ok: (iso: string) => boolean): string | null {
  const c = CROPS[host];
  let probe = after;
  for (let i = 0; i < 6; i++) {
    const s = nextSowing(c, zone, probe);
    if (!s) return null;
    const end = windowEnd(s.from, s.w);
    for (let d = addDays(s.from, c.days[0] - 10); d <= addDays(end, c.days[1] - 10); d = addDays(d, 3)) if (d > after && ok(d)) return d;
    probe = addDays(end, 1);
  }
  return null;
}

function timingFor(p: Practice, f: GrowFacts, today: string): { when: When; stops: Reason[] } {
  const stops: Reason[] = [];
  const t = p.timing;
  if (f.state.kind !== "crop") {
    if (t.kind === "window") {
      for (const w of t.windows) if (windowApplies(w, f.zone) && inWindow(today, w)) return { when: { kind: "now", until: windowEnd(today, w) }, stops };
      const opens = t.windows.filter((w) => windowApplies(w, f.zone)).map((w) => nextOpen(today, w)).sort()[0];
      if (!opens) return { when: { kind: "missed" }, stops };
      return { when: daysBetween(today, opens) <= 45 ? { kind: "soon", from: opens } : { kind: "next", from: opens }, stops };
    }
    return { when: { kind: "now" }, stops };
  }
  const s = f.state;
  const host = s.crop;
  const companions = p.adds.crops ?? [];
  const at = anchorOf(s);
  const dap = daysBetween(at, today);
  const growing = ["sown", "transplanting", "tillering", "panicle", "flowering"];
  const later = (why?: string): { when: When; stops: Reason[] } => {
    const from = nextPlanting(host, f, today, companions);
    if (why) stops.push(minus(why));
    if (!from) return { when: { kind: "missed" }, stops };
    const lead = t.kind === "days-after-planting" ? Math.min(0, t.from) : 0;
    const prep = addDays(from, lead);
    return { when: { kind: "next", from: prep > today ? prep : today }, stops };
  };
  if (CROPS[host].perennial && (t.kind === "days-after-planting" || t.kind === "growing")) return { when: { kind: "now" }, stops };
  switch (t.kind) {
    case "any": return { when: { kind: "now" }, stops };
    case "growing": {
      if (growing.includes(s.stage)) return { when: { kind: "now" }, stops };
      if (s.stage === "nursery") return { when: { kind: "soon", from: at > today ? at : today }, stops };
      return later("The crop is too close to harvest for this now.");
    }
    case "window": {
      const w = t.windows.find((x) => windowApplies(x, f.zone) && inWindow(today, x));
      if (w) return { when: { kind: "now", until: windowEnd(today, w) }, stops };
      const opens = t.windows.filter((x) => windowApplies(x, f.zone)).map((x) => nextOpen(today, x)).sort()[0];
      return opens ? { when: { kind: daysBetween(today, opens) <= 45 ? "soon" : "next", from: opens } as When, stops } : { when: { kind: "missed" }, stops };
    }
    case "days-after-planting": {
      if (dap < t.from) return { when: { kind: "soon", from: addDays(at, t.from) }, stops };
      if (dap <= t.to) return { when: { kind: "now", until: addDays(at, t.to) }, stops };
      return later(`This crop is ${dap} days in; the window was day ${Math.max(0, t.from)} to ${t.to}.`);
    }
    case "with-sowing": case "before-sowing": {
      const grace = p.graceDays ?? 0;
      const companionsFit = !companions.length || companions.some((k) => sowableOn(CROPS[k], f.zone, at) || sowableOn(CROPS[k], f.zone, addDays(at, grace)));
      if (!companionsFit) return later(`${companions.map(nameOf).join(" / ")} is not sown in the season this crop went in.`);
      if (t.kind === "with-sowing" ? dap <= grace : dap < 0) return { when: { kind: "now", until: addDays(at, grace) }, stops };
      return later(dap > 0 ? `It has to go in with the crop; this one was planted ${dap} days ago.` : undefined);
    }
    case "stage": {
      // a relay crop is sown into the host near its harvest: that date must fall in the partner's season
      const relayOk = (iso: string) => companions.length === 0 || companions.some((k) => cropWindows(CROPS[k], f.zone)
        .some((w) => (!p.companionSeasons || p.companionSeasons.includes(w.season)) && inWindow(iso, w)));
      const hw = harvestWindow(f);
      const order = ["nursery", "transplanting", "sown", "tillering", "panicle", "flowering", "grain-fill", "mature", "harvested"];
      const ahead = order.indexOf(s.stage) < order.indexOf(t.stages[0]!) && hw ? addDays(hw[0], -10) : null;
      // a recorded stage that is long out of date (relay date already past) is treated as missed, not as "soon"
      const relayDate = t.stages.includes(s.stage) ? today : ahead && ahead > today ? ahead : null;
      if (relayDate && relayOk(relayDate)) {
        const free = freeFromOf(f, today);
        return relayDate === today ? { when: { kind: "now", until: free ? addDays(free, -2) : undefined }, stops } : { when: { kind: "soon", from: relayDate }, stops };
      }
      const next = nextRelay(host, f.zone, hw && hw[1] > today ? hw[1] : today, relayOk);
      if (relayDate) stops.push(minus(`This crop comes to harvest outside the ${companions.map(short).join(" / ")} season.`));
      else stops.push(minus("The right stage for this has passed."));
      return next ? { when: { kind: "next", from: next }, stops } : { when: { kind: "missed" }, stops };
    }
  }
}

/** evaluate one practice on one field (exported for the page's "why not" and for tests) */
export function evaluate(p: Practice, f: GrowFacts, today: string): { suggestion: Suggestion | null; notHere: NotHere | null } {
  const timing = timingFor(p, f, today);
  const needs = checkNeeds(p, f, timing.when.kind === "now" || timing.when.kind === "soon", today);
  const hardStops = [...needs.stops, ...timing.stops.filter((r) => r.tone === "stop")];
  if (hardStops.length) return { suggestion: null, notHere: { practice: p, reasons: hardStops } };
  if (timing.when.kind === "missed") return { suggestion: null, notHere: { practice: p, reasons: [stop("No time this year fits the crop and its partner here.")] } };
  const cautions = [...needs.cautions, ...timing.stops];
  let pair: PairFit | undefined;
  if (f.state.kind === "crop" && p.adds.crops?.length) {
    const at = anchorOf(f.state);
    const fitting = p.adds.crops.find((k) => sowableOn(CROPS[k], f.zone, at)) ?? p.adds.crops[0]!;
    pair = pairFit(f.state.crop, fitting);
  }
  return { suggestion: { practice: p, score: scoreOf(p, needs.fit, cautions, timing.when), when: timing.when, fit: needs.fit, cautions, pair }, notHere: null };
}

// ------------------------------------------------------------------ planting plans for an empty field
const ROTATION_FAMILY_NOTE = "Same plant family as the last crop: its pests and diseases carry over.";

/**
 * Plant-available water held in the root zone at sowing, for crops sown into moisture left by
 * paddy or stored by the monsoon in heavy soil (planning values per soil class, labelled as such).
 */
const STORED_MM: Record<Soil, number> = { clay: 150, black: 150, loam: 100, saline: 80, "red-sandy": 60, sandy: 40 };
const sort3 = (r: Reason, fit: Reason[], cautions: Reason[], stops: Reason[]) => (r.tone === "plus" ? fit : r.tone === "minus" ? cautions : stops).push(r);

export function plantPlans(f: GrowFacts, start: string, previous?: CropId, blocked?: { crop: CropId; reasons: Reason[] }[]): PlantPlan[] {
  const plans: PlantPlan[] = [];
  const normals = normalsFor(f.district, f.zone);
  for (const id of MAIN_CROPS) {
    const c = CROPS[id];
    if (c.perennial) continue;
    const s = nextSowing(c, f.zone, start);
    if (!s || daysBetween(start, s.from) > 30) continue;
    const fit: Reason[] = [], cautions: Reason[] = [], stops: Reason[] = [];
    const season = s.w.season;
    // soil
    if (f.soil === "saline" && !c.soils.includes("saline")) cautions.push(minus("Salty soil cuts the yield of most crops; test the soil first."));
    else if (c.soils.includes(f.soil)) fit.push(plus(`Grows well on ${SOIL_WORD[f.soil]} soil.`));
    else cautions.push(minus(`Not the best soil for it (${SOIL_WORD[f.soil]}).`));
    // water
    const rainfedRabi = f.water === "rainfed" || f.waterSure === "none";
    if (c.water === "high" && (rainfedRabi || f.waterSure === "limited")) stops.push(stop(`${c.name.en} needs plenty of water; yours is ${f.waterSure === "limited" ? "limited" : "not assured"}.`));
    else if (season !== "kharif" && rainfedRabi) {
      if (c.residualMoisture && (f.soil === "clay" || f.soil === "black") && previous === "paddy") fit.push(plus("Grows on the moisture the paddy left in the soil."));
      else if (season === "rabi" && c.storedMoisture && (f.soil === "black" || f.soil === "clay")) fit.push(plus("Grows on the moisture the monsoon stored in heavy soil."));
      else stops.push(stop(season === "summer" ? "A summer crop needs irrigation." : "A rabi crop without irrigation needs heavy soil that holds the monsoon's moisture."));
    } else if (c.water === "low" && f.waterSure !== "assured") fit.push(plus("Needs little water."));
    else if (c.water === "low") fit.push(plus("Needs little water: you save pumping."));
    // drainage
    // waterlogging is a monsoon risk: a stop for kharif, a caution in the drier rabi and summer seasons
    if (f.drainage === "waterlogs" && c.waterlog === "none") {
      if (season === "kharif") stops.push(stop("Your field waterlogs in the rains; this crop's roots rot in standing water."));
      else cautions.push(minus("Your field waterlogs after heavy rain: sow on ridges or raised beds and keep the drains open."));
    }
    if (f.drainage === "drains-fast" && c.waterlog === "tolerant" && c.water === "high") stops.push(stop("Your field drains too fast to hold paddy water."));
    // rotation
    if (previous) {
      const P = CROPS[previous];
      if (previous === id) cautions.push(minus("The same crop again: pests and diseases build up season after season."));
      else if (P.family === c.family) cautions.push(minus(ROTATION_FAMILY_NOTE));
      if (!P.fixesN && c.fixesN) fit.push(plus(`After ${short(previous)}, a legume puts nitrogen back into the soil.`));
    }
    // time on the field: a summer crop must be off before kharif
    const harvestBy: [string, string] = [addDays(s.from, c.days[0]), addDays(s.from, c.days[1])];
    if (season === "summer" && md(harvestBy[1]) > "06-30" && harvestBy[1].slice(0, 4) === s.from.slice(0, 4)) cautions.push(minus("May still be in the field when kharif begins."));
    if (season === "rabi" && c.days[1] > 150) cautions.push(minus("A long crop for rabi; it may run into the summer heat."));
    if (f.water === "canal" && (season === "summer" || (md(harvestBy[1]) >= "04-10" && md(harvestBy[1]) <= "06-10"))) cautions.push(minus("Delta canals usually close in April; this crop may need water after that. Plan a borewell or an earlier sowing."));
    const major = MAJOR[f.zone][season]?.includes(id);
    if (major) fit.push(plus(`Widely grown in the ${ZONES[f.zone].name.en} zone in ${season}: seed, buyers and advice are close by.`));
    // climate, water and soil: the crop's own biology against this place's 30-year normals
    let climate: PlantPlan["climate"];
    let coverPct: number | null = null;
    let dryCoverPct: number | null = null;
    const agro = agroOf(id);
    if (normals) {
      const days = Math.round((c.days[0] + c.days[1]) / 2);
      const cal = calendar(agro, s.from, days);
      const water = waterBudget(id, agro, s.from, days, normals, f.soil);
      const cr = climateRisks(c.name.en, agro, cal, normals);
      cr.reasons.forEach((r) => sort3(r, fit, cautions, stops));
      if (water) {
        const intoMoisture = (c.residualMoisture && previous === "paddy" && (f.soil === "clay" || f.soil === "black")) || (season === "rabi" && c.storedMoisture && (f.soil === "black" || f.soil === "clay"));
        // kharif rain-fed sowing waits for the first good rains, which leave the root zone about half full
        const stored = intoMoisture ? STORED_MM[f.soil] : season === "kharif" && (f.water === "rainfed" || f.waterSure === "none") ? STORED_MM[f.soil] / 2 : 0;
        const demand = water.etcMm + water.paddyExtraMm;
        coverPct = demand > 0 ? Math.min(100, Math.round(((water.peffMm + stored) / demand) * 100)) : 100;
        const need = Math.max(0, water.needMm - stored), needDry = Math.max(0, water.needDryMm - stored);
        if (f.water === "rainfed" || f.waterSure === "none") {
          const dryCover = demand > 0 ? Math.min(100, Math.round(((demand - needDry) / demand) * 100)) : 100;
          dryCoverPct = dryCover;
          // the monthly effective-rain rule is conservative and rain-fed crops yield less rather than die, so only very low cover is a stop
          const what = `Rain${stored ? " and soil moisture" : ""}`;
          if (coverPct < 25) stops.push(stop(`${what} cover only about ${coverPct}% of its water need here in a normal year. Without irrigation it fails most years.`));
          else if (coverPct < 60) cautions.push(minus(`${what} cover about ${coverPct}% of its water need in a normal year and ${dryCover}% in a dry year: expect low yields in dry years; a farm pond for one or two life-saving irrigations makes the difference.`));
          else if (coverPct < 85) cautions.push(minus(`${what} cover about ${coverPct}% of its water need in a normal year, ${dryCover}% in a dry year: one life-saving irrigation helps.`));
          else fit.push(plus(`Normal rain${stored ? " and soil moisture" : ""} cover about ${coverPct}% of its water need.`));
        } else if (need === 0) fit.push(plus("Normal rain covers its water need; irrigate only in a dry spell."));
        else if (f.waterSure === "limited" && need > 300) cautions.push(minus(`Needs about ${need} mm of irrigation in a normal year (${needDry} mm in a dry year). With limited water, check you can give it at the critical stages.`));
        else fit.push(plus(`Needs about ${need} mm of irrigation in a normal year, ${needDry} mm in a dry year.`));
      }
      climate = { cal, water, heatAtFlower: cr.heatAtFlower, heatLimit: agro?.heatFlowerC ?? null, place: normals.place, coverPct };
    }
    soilTestRisks(c.name.en, agro, f.soilTest).forEach((r) => sort3(r, fit, cautions, stops));
    if (daysBetween(start, s.from) <= 3) outlookRisks("sow", f.outlook, s.from).forEach((r) => sort3(r, fit, cautions, stops));
    // hands and money
    if ((c.use === "vegetable" || c.use === "spice") && f.labour === "family" && f.areaAcres > 1) cautions.push(minus("Picking and care need many hands on more than an acre."));
    const left = daysBetween(s.from, windowEnd(s.from, s.w));
    if (left < 7) cautions.push(minus(left <= 0 ? "Today is the last sowing day in the usual window." : `Only ${left} day${left === 1 ? "" : "s"} left in the usual sowing window.`));
    if (stops.length) { blocked?.push({ crop: id, reasons: stops }); continue; }
    const sowTo = windowEnd(s.from, s.w);
    // the best tested companion system for this crop on this field, as if sown on s.from
    const asSown: GrowFacts = { ...f, state: { kind: "crop", crop: id, stage: "sown", plantedOn: s.from } };
    const tested = PRACTICES.filter((p) => p.hosts.includes(id) && (p.kind === "intercrop" || p.kind === "trap" || p.kind === "integration"))
      .map((p) => evaluate(p, asSown, s.from).suggestion)
      .filter((x): x is Suggestion => !!x && (x.when.kind === "now" || x.when.kind === "soon"))
      .sort((a, b) => b.score - a.score)[0];
    let traitPair: PairFit | undefined;
    if (!tested) {
      traitPair = MAIN_CROPS.filter((k) => k !== id && !CROPS[k].perennial && CROPS[k].use !== "cash" && CROPS[k].days[1] <= c.days[1] + 20 && sowableOn(CROPS[k], f.zone, s.from))
        .map((k) => pairFit(id, k)).filter((x) => x.verdict === "good").sort((a, b) => b.score - a.score)[0];
    }
    // missing water data must not be an advantage: an unknown cover takes the average penalty
    const dryPenalty = f.waterSure === "assured" ? 0 : coverPct != null ? ((100 - coverPct) / 100) * 1.5 : 0.75;
    const base = (c.use === "pulse" ? 0.8 : 0) + (c.water === "low" ? 0.4 : 0) + (major ? 1.5 : 0) + (tested ? EVIDENCE_WEIGHT[tested.practice.evidence] * 0.4 : 0) - dryPenalty;
    const score = Math.round((base + fit.length * 1.1 - cautions.length * 1.2 + (s.from === start ? 0.5 : 0)) * 10) / 10;
    const money = moneyFor(id, season, { irrigated: !(f.water === "rainfed" || f.waterSure === "none"), ky: agro?.ky ?? null, dryCoverPct });
    if (money?.marginA2flRs != null && money.marginA2flRs < 0) cautions.push(minus("At the support price and the state's average yield it does not cover its paid-out cost: grow it only if your yield or price is well above average."));
    if (money?.dryYearCutPct != null && money.dryYearCutPct >= 10) cautions.push(minus(`In a dry year expect about ${money.dryYearCutPct}% less grain here (FAO yield response to water).`));
    const varieties = varietiesFor(id, season).slice(0, 4).map((v) => ({ name: v.name, days: v.days, notes: v.notes }));
    plans.push({ crop: id, score, sowFrom: s.from, sowTo, harvestBy, fit, cautions, with: tested, traitPair, climate, money, varieties });
  }
  return plans.filter((p) => p.score >= 0).sort((a, b) => b.score - a.score || a.crop.localeCompare(b.crop)).slice(0, 7);
}

// ------------------------------------------------------------------ the whole answer
export function advise(input: GrowFacts, today: string): Advice {
  const assumptions: LText[] = [en("Sowing windows are typical Andhra Pradesh windows; your variety's window from the seed packet or the KVK wins.")];
  let f = input;
  // facts that cannot be true together, or are out of date, are corrected and said so (never silently)
  if (f.water === "rainfed" && f.waterSure === "assured") { f = { ...f, waterSure: "none" }; assumptions.push(en("Rain alone is never assured for a whole crop, so the water is read as not assured.")); }
  if (f.state.kind === "crop" && !isIsoDate(f.state.plantedOn)) {
    f = { ...f, state: { kind: "empty", readyFrom: today, previous: f.state.crop } };
    assumptions.push(en("The sowing date could not be read, so the field is read as free. Enter the date to get advice for the crop."));
  } else if (f.state.kind === "empty" && !isIsoDate(f.state.readyFrom)) {
    f = { ...f, state: { ...f.state, readyFrom: today } };
  }
  if (f.state.kind === "crop" && !CROPS[f.state.crop].perennial && f.state.stage !== "harvested") {
    const since = daysBetween(anchorOf(f.state), today);
    if (since > cropDays(f.state)[1] + 30) {
      assumptions.push(en(`The recorded stage (${f.state.stage}) looks out of date: this crop went in ${since} days ago. It is read as harvested; correct the stage if it is still in the field.`));
      f = { ...f, state: { kind: "empty", readyFrom: today, previous: f.state.crop } };
    } else if (since < -40) {
      assumptions.push(en("The sowing date is in the future; advice is for when it goes in."));
    }
  }
  let mode: Advice["mode"] = "empty";
  let freeFrom: string | undefined;
  if (f.state.kind === "crop") {
    mode = "growing";
    const hw = harvestWindow(f);
    if (hw && (f.state.stage === "grain-fill" || f.state.stage === "mature" || f.state.stage === "harvested")) {
      mode = "ending";
      freeFrom = freeFromOf(f, today) ?? today;
    }
  }
  const crop = f.state.kind === "crop" ? f.state.crop : null;
  const candidates = PRACTICES.filter((p) => p.kind !== "adapted" && (crop ? p.hosts.includes(crop) : p.forEmptyField));
  // an empty field also gets the empty-field systems; an ending field gets them for after harvest
  const extra = mode === "ending" ? PRACTICES.filter((p) => p.forEmptyField && !candidates.includes(p)) : [];
  const now: Suggestion[] = [], later: Suggestion[] = [], notHere: NotHere[] = [];
  for (const p of candidates) {
    const r = evaluate(p, f, today);
    if (r.notHere) notHere.push(r.notHere);
    else if (r.suggestion) (r.suggestion.when.kind === "now" ? now : later).push(r.suggestion);
  }
  if (extra.length && freeFrom) {
    const free: GrowFacts = { ...f, state: { kind: "empty", readyFrom: freeFrom, previous: crop ?? undefined } };
    for (const p of extra) {
      const r = evaluate(p, free, freeFrom);
      if (r.suggestion) later.push({ ...r.suggestion, when: r.suggestion.when.kind === "now" ? { kind: "soon", from: freeFrom } : r.suggestion.when });
    }
  }
  // the forecast against today's jobs
  const JOB: Record<string, Job> = { "rice-fallow-pulse": "sow", "rice-fallow-maize": "sow", "paddy-bund": "sow", "drone-spray": "spray", awd: "awd", "rice-fish": "stock-animals", "rice-duck": "stock-animals" };
  for (const s of now) {
    const job = JOB[s.practice.id] ?? (s.practice.timing.kind === "with-sowing" ? "sow" : null);
    if (!job) continue;
    for (const r of outlookRisks(job, f.outlook, today)) (r.tone === "plus" ? s.fit : s.cautions).push(r);
  }
  const normals = normalsFor(f.district, f.zone);
  const cropRead = cropNow(f, today, normals);
  const byScore = (a: Suggestion, b: Suggestion) => b.score - a.score || a.practice.id.localeCompare(b.practice.id);
  const byDate = (a: Suggestion, b: Suggestion) => ("from" in a.when ? a.when.from : "").localeCompare("from" in b.when ? b.when.from : "") || byScore(a, b);
  now.sort(byScore);
  later.sort(byDate);

  let plant: PlantPlan[] = [];
  const plantBlocked: { crop: CropId; reasons: Reason[] }[] = [];
  if (mode === "empty" && f.state.kind === "empty") {
    const start = f.state.readyFrom > today ? f.state.readyFrom : today;
    plant = plantPlans(f, start, f.state.previous, plantBlocked);
  } else if (mode === "ending" && freeFrom) {
    plant = plantPlans(f, freeFrom, crop ?? undefined, plantBlocked);
  }

  // practices that cannot share one field and season, reported once per season (this crop: now and soon; the next crop)
  const conflicts: Conflict[] = [];
  const clashes = (x: string, y: string) => !!PRACTICE_BY_ID[x]?.conflictsWith?.includes(y) || !!PRACTICE_BY_ID[y]?.conflictsWith?.includes(x);
  for (const [season, list] of [["this", [...now, ...later.filter((x) => x.when.kind === "soon")]], ["next", later.filter((x) => x.when.kind === "next")]] as const) {
    const ids = [...new Set(list.map((x) => x.practice.id))].sort();
    let edges = ids.flatMap((x, i) => ids.slice(i + 1).filter((y) => clashes(x, y)).map((y) => [x, y] as const));
    while (edges.length) {
      // the practice with the most clashes speaks first (ties: AWD, the common one), so one sentence covers several
      const degree = (n: string) => edges.filter((e) => e.includes(n)).length;
      const hub = ids.filter((n) => degree(n) > 0).sort((m, n) => degree(n) - degree(m) || (m === "awd" ? -1 : n === "awd" ? 1 : m.localeCompare(n)))[0]!;
      const others = edges.filter((e) => e.includes(hub)).map((e) => (e[0] === hub ? e[1] : e[0]));
      edges = edges.filter((e) => !e.includes(hub));
      const names = others.map((o) => PRACTICE_BY_ID[o]!.title.en.toLowerCase());
      const joined = names.length > 1 ? `${names.slice(0, -1).join(", ")} and ${names.at(-1)}` : names[0]!;
      const hubTitle = PRACTICE_BY_ID[hub]!.title.en;
      const wetOnly = hub === "awd" && others.every((o) => ["rice-fish", "rice-duck", "azolla"].includes(o));
      conflicts.push({ a: hub, b: others.join(","), season, why: en(wetOnly
        ? `${joined[0]!.toUpperCase()}${joined.slice(1)} need${names.length > 1 ? "" : "s"} standing water all season; ${hubTitle.toLowerCase()} lets the field dry. Choose one way for each season.`
        : `${hubTitle} does not go with ${joined} in the same field and season. Choose one.`) });
    }
  }
  if (normals) {
    const where = normals.level === "district" ? normals.place + " district" : normals.place;
    assumptions.push(en(normals.station
      ? `Climate: temperatures are the IMD ${normals.station.name} observatory's ${normals.station.period} normals${normals.station.km ? ` (${normals.station.km} km from the district town)` : ""}; rain and evaporation are ${CLIMATE_SOURCE.period} grid estimates for ${where} (${CLIMATE_SOURCE.title}).`
      : `Climate: ${CLIMATE_SOURCE.period} monthly normals for ${where} (${CLIMATE_SOURCE.title}); gridded estimates, not a station record, so heat is only a hard stop well above a crop's limit.`));
  }
  else assumptions.push(en("No climate normals for this place: water and heat checks are skipped."));
  if (f.outlook?.days.length) assumptions.push(en(`Forecast: the next ${f.outlook.days.length} days for ${f.outlook.place}.`));
  return {
    facts: f, mode, freeFrom, now, later, plant, plantBlocked, notHere, conflicts, assumptions, crop: cropRead,
    climate: { place: normals?.place ?? null, level: normals?.level ?? null, station: normals?.station ? { name: normals.station.name, period: normals.station.period, url: normals.station.url } : null, outlookPlace: f.outlook?.days.length ? f.outlook.place : null },
  };
}

/** ideas from abroad that were changed for Andhra Pradesh, with what to use instead */
export const ADAPTED = PRACTICES.filter((p) => p.kind === "adapted");

// ------------------------------------------------------------------ the crop in the field
/** where the crop is, what comes next, what the climate holds for the rest of its season */
export function cropNow(f: GrowFacts, today: string, normals: Normals | null): CropNow | undefined {
  if (f.state.kind !== "crop") return undefined;
  const c = CROPS[f.state.crop];
  if (c.perennial) return undefined;
  const agro = agroOf(f.state.crop);
  const at = anchorOf(f.state);
  const cd = cropDays(f.state);
  const days = Math.round((cd[0] + cd[1]) / 2);
  const cal = calendar(agro, at, days);
  const day = daysBetween(at, today);
  const variety = findVariety(f.state.crop, f.state.variety, seasonOn(f.state.plantedOn))?.name ?? null;
  const next = cal.critical.find((x) => x.to >= today) ?? null;
  const risks: Reason[] = [];
  let water: CropNow["water"] = null;
  if (normals) {
    const ahead = climateRisks(c.name.en, agro, cal, normals).reasons
      .filter((r) => !/flower/i.test(r.text.en) || (cal.flowering && cal.flowering.to >= today))
      .filter((r) => !/Harvest falls/.test(r.text.en) || cal.end >= today)
      .filter((r) => !/season averages/.test(r.text.en));
    risks.push(...ahead.map((r) => (r.tone === "stop" ? { ...r, tone: "minus" as const } : r)));
    if (day < days) water = waterBudget(f.state.crop, agro, at, days, normals, f.soil, today > at ? today : at);
  }
  const outlook: Reason[] = [];
  const o = f.outlook;
  if (o?.days.length) {
    const soon = o.days.filter((d) => d.date >= today && d.date < addDays(today, 3));
    const rain3 = soon.reduce((x, d) => x + (d.rainMm ?? 0), 0);
    const hottest = Math.max(...o.days.slice(0, 5).map((d) => d.tMax ?? -99));
    const stage = stageWord(cal, today);
    if (rain3 >= 50) outlook.push(minus(`About ${Math.round(rain3)} mm of rain in the next 3 days: open the field drains${stage === "ripening" ? " and delay harvest until it dries" : ""}.`));
    const warmFrom = agro?.heatFlowerC != null ? agro.heatFlowerC - (agro.heatIsFailure ? 4 : 0) : null;
    if (agro?.heatFlowerC != null && warmFrom != null && hottest >= warmFrom && (stage === "flowering" || (cal.flowering && cal.flowering.from <= addDays(today, 5) && cal.flowering.to >= today))) {
      outlook.push(minus(`Highs of ${Math.round(hottest)}°C are forecast while it flowers (limit ${agro.heatFlowerC}°C): irrigate in the evening to cool the crop.`));
    }
    for (const a of o.alerts.slice(0, 1)) outlook.push(minus(`Official alert: ${a.title}.`));
  }
  return { crop: f.state.crop, variety, day, cal, stage: stageWord(cal, today), next, water, heatLimit: agro?.heatFlowerC ?? null, risks, outlook };
}
