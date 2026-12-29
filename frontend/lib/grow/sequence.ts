/**
 * Year planner: the best two or three crop sequences for the next twelve months on one field.
 *
 * From the day the field is free, each step asks the same planting check the page uses (zone,
 * soil, water, drainage, climate, soil test, rotation after the previous crop) for crops whose window
 * opens within 30 days, allowing a short fallow when nothing opens. Chains keep at most three crops,
 * each step starts a week after the previous harvest (field preparation), and nothing runs past
 * twelve months. A chain scores the sum of its steps plus rotation: a legume in the year, no crop
 * family twice in a row, and months the field is covered.
 */
import type { LText } from "@/lib/demo/types";
import { CROPS } from "./crops";
import { addDays, daysBetween, harvestWindow, plantPlans } from "./engine";
import type { Advice, CropId, GrowFacts, PlantPlan } from "./types";

export interface YearStep { crop: CropId; sowFrom: string; harvestBy: [string, string]; score: number; fallowDays: number; plan: PlantPlan }
export interface YearPlan { steps: YearStep[]; score: number; why: LText[]; coveredMonths: number; irrigationMm: number | null; marginA2flRs: number | null }

const HORIZON = 365;
const PREP_DAYS = 7;
/** Days a field may lie empty before the next look: from January a rain-fed one waits for June. */
export const WAITS = [0, 30, 60, 90, 120, 150, 180];
const en = (s: string): LText => ({ en: s });

/** the day this field is next free, and the crop it leaves behind */
export function yearStart(a: Advice, today: string): { from: string; previous?: CropId } {
  const f = a.facts;
  if (f.state.kind === "empty") return { from: f.state.readyFrom > today ? f.state.readyFrom : today, previous: f.state.previous };
  if (a.freeFrom) return { from: a.freeFrom, previous: f.state.crop };
  const hw = harvestWindow(f);
  return { from: hw ? addDays(hw[1] > today ? hw[1] : today, 7) : today, previous: f.state.crop };
}

/** year plans for an advice, or none for tree crops */
export function yearPlansFor(a: Advice, today: string): YearPlan[] {
  if (a.facts.state.kind === "crop" && CROPS[a.facts.state.crop].perennial) return [];
  const { from, previous } = yearStart(a, today);
  return yearPlans(a.facts, from, previous);
}

export function yearPlans(f: GrowFacts, from: string, previous: CropId | undefined, limit = 3): YearPlan[] {
  const end = addDays(from, HORIZON);
  const memo = new Map<string, PlantPlan[]>();
  const options = (date: string, prev: CropId | undefined): { plans: PlantPlan[]; fallow: number } => {
    // try the date itself, then after a longer and longer fallow
    for (const wait of WAITS) {
      const d = addDays(date, wait);
      if (d > addDays(end, -60)) break;
      const key = `${d}|${prev ?? ""}`;
      if (!memo.has(key)) memo.set(key, plantPlans({ ...f, state: { kind: "empty", readyFrom: d, previous: prev } }, d, prev).slice(0, 4));
      const plans = memo.get(key)!.filter((p) => p.harvestBy[1] <= end);
      if (plans.length) return { plans, fallow: wait + daysBetween(d, plans[0]!.sowFrom) };
    }
    return { plans: [], fallow: 0 };
  };

  const chains: YearStep[][] = [];
  const walk = (date: string, prev: CropId | undefined, chain: YearStep[]) => {
    if (chain.length === 3) { chains.push(chain); return; }
    const { plans } = options(date, prev);
    if (!plans.length) { if (chain.length) chains.push(chain); return; }
    // never the same crop twice in a row
    for (const p of plans.filter((x) => x.crop !== prev).slice(0, chain.length === 0 ? 4 : 3)) {
      const fallowDays = Math.max(0, daysBetween(date, p.sowFrom));
      const step: YearStep = { crop: p.crop, sowFrom: p.sowFrom, harvestBy: p.harvestBy, score: p.score, fallowDays, plan: p };
      walk(addDays(p.harvestBy[1], PREP_DAYS), p.crop, [...chain, step]);
    }
  };
  walk(from, previous, []);

  const scored = chains.map((steps) => {
    const why: LText[] = [];
    let score = steps.reduce((s, x) => s + x.score, 0);
    const legumes = steps.filter((s) => CROPS[s.crop].fixesN).length;
    if (legumes) { score += 1.5; why.push(en(legumes > 1 ? `${legumes} legumes in the year put nitrogen back into the soil.` : "A legume in the year puts nitrogen back into the soil.")); }
    const repeats = steps.filter((s, i) => i > 0 && CROPS[steps[i - 1]!.crop].family === CROPS[s.crop].family).length + (previous && steps[0] && CROPS[previous].family === CROPS[steps[0].crop].family ? 1 : 0);
    if (repeats) { score -= 2.5 * repeats; why.push(en("The same plant family follows itself, so pests carry over.")); }
    else if (steps.length > 1) why.push(en("No crop family follows itself: pests and diseases are broken each season."));
    const covered = steps.reduce((s, x) => s + daysBetween(x.sowFrom, x.harvestBy[1]), 0);
    const coveredMonths = Math.round(covered / 30.4);
    score += coveredMonths * 0.15;
    why.push(en(`The field is cropped about ${coveredMonths} of the next 12 months.`));
    const water = steps.map((s) => s.plan.climate?.water?.needMm ?? null);
    const irrigationMm = water.every((w) => w != null) ? Math.round((water as number[]).reduce((a, b) => a + b, 0) / 10) * 10 : null;
    const margins = steps.map((s) => s.plan.money?.marginA2flRs ?? null);
    const marginA2flRs = margins.every((m) => m != null) ? (margins as number[]).reduce((a, b) => a + b, 0) : null;
    return { steps, score: Math.round(score * 10) / 10, why, coveredMonths, irrigationMm, marginA2flRs };
  });

  // best first; keep chains that start with different crops so the farmer sees real alternatives
  const out: YearPlan[] = [];
  for (const c of scored.sort((a, b) => b.score - a.score)) {
    const sig = c.steps.map((s) => s.crop).join(">");
    if (out.some((o) => o.steps[0]?.crop === c.steps[0]?.crop || o.steps.map((s) => s.crop).join(">") === sig)) continue;
    out.push(c);
    if (out.length === limit) break;
  }
  return out;
}
