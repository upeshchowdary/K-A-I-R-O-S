/** Twelve months on one field, built crop by crop. Every choice comes from the same planting check the engine uses, so a year that is picked by hand obeys the same rules as one the engine makes. */
import type { Field } from "@/lib/demo/types";
import { FIELD_EXTRA, NEW_FIELD, soilTestFor, type FieldExtra } from "@/lib/demo/grow";
import { CROPS } from "@/lib/grow/crops";
import { addDays, daysBetween, plantPlans } from "@/lib/grow/engine";
import { WAITS } from "@/lib/grow/sequence";
import type { CropId, FieldState, GrowFacts, PlantPlan, StageKey } from "@/lib/grow/types";

const PREP = 7, YEAR = 365; // a week to clear and plough between two crops, as in the engine's own year planner
export interface Step { crop: CropId; from: string; till: string; early: string; plan: PlantPlan }
export const cropName = (id: CropId) => CROPS[id].name.en.replace(/\s*\(.*\)$/, "");
export const groupOf = (id: CropId): "grain" | "pulse" | "oil" | "other" => { const u = CROPS[id].use; return u === "cereal" ? "grain" : u === "pulse" ? "pulse" : u === "oilseed" ? "oil" : "other"; };

/** What a farmer can sow once the field is free: what opens soon first, then what a wait of up to three months would allow; the next monsoon's crops when there is nothing sooner. */
export function choicesAt(f: GrowFacts, date: string, previous: CropId | undefined, end: string): PlantPlan[] {
  const out: PlantPlan[] = [];
  for (const wait of WAITS) {
    const d = addDays(date, wait);
    if (d > addDays(end, -60) || (wait > 90 && out.length)) break;
    for (const p of plantPlans({ ...f, state: { kind: "empty", readyFrom: d, previous } }, d, previous)) if (p.harvestBy[1] <= end && p.crop !== previous && !out.some((x) => x.crop === p.crop)) out.push(p);
  }
  return out;
}
export const nextFree = (steps: Step[], from: string) => (steps.length ? addDays(steps.at(-1)!.till, PREP) : from);
/** Lays the chosen crops one after another. A crop that no longer fits (a fact was changed) ends the row there. */
export function layYear(f: GrowFacts, from: string, previous: CropId | undefined, crops: CropId[]): Step[] {
  const steps: Step[] = [], end = addDays(from, YEAR);
  for (const crop of crops) {
    const plan = choicesAt(f, nextFree(steps, from), steps.at(-1)?.crop ?? previous, end).find((p) => p.crop === crop);
    if (!plan) break;
    steps.push({ crop, from: plan.sowFrom, early: plan.harvestBy[0], till: plan.harvestBy[1], plan });
  }
  return steps;
}
/** The year in three figures. Money and water stay unknown when any crop's figure is unknown. */
export function sumYear(steps: Step[]) {
  const all = (xs: (number | null | undefined)[]) => (steps.length && xs.every((x) => x != null) ? (xs as number[]).reduce((a, b) => a + b, 0) : null);
  const water = all(steps.map((s) => s.plan.climate?.water?.needMm));
  return { months: Math.round(steps.reduce((a, s) => a + daysBetween(s.from, s.till), 0) / 30.4), money: all(steps.map((s) => s.plan.money?.marginA2flRs)), water: water === null ? null : Math.round(water / 10) * 10, pulse: steps.some((s) => CROPS[s.crop].fixesN) };
}

// ---- a field as the engine reads it
export type FactKey = "zone" | "soil" | "water" | "waterSure" | "drainage" | "budget" | "labour" | "animalsOk" | "tenant" | "state" | "areaAcres";
const WATER: [RegExp, Pick<GrowFacts, "water" | "waterSure">][] = [[/bore/i, { water: "borewell", waterSure: "limited" }], [/rain/i, { water: "rainfed", waterSure: "none" }], [/tank/i, { water: "tank", waterSure: "limited" }], [/canal/i, { water: "canal", waterSure: "limited" }]];
const STAGES: StageKey[] = ["nursery", "transplanting", "sown", "tillering", "panicle", "flowering", "grain-fill", "mature"];
/** The recorded field turned into facts, and which of them are only starting guesses. `ground`: what its place on the map tells (district, soil). */
export function factsOf(field: Field, crop: CropId | null, today: string, ground: FieldExtra = NEW_FIELD): { facts: GrowFacts; guessed: FactKey[] } {
  const known = FIELD_EXTRA[field.id], x = known ?? { ...ground, ...WATER.find(([r]) => r.test(field.irrigation.en))?.[1] };
  const planted = field.transplantDate ?? field.sowDate, stage = STAGES.find((s) => s === field.stage);
  const state: FieldState = crop && stage ? { kind: "crop", crop, stage, plantedOn: planted ?? addDays(today, -30), variety: field.variety?.en } : { kind: "empty", readyFrom: today, previous: crop ?? x.previous };
  return {
    facts: { fieldId: field.id, fieldName: field.name, areaAcres: field.areaAcres, district: x.district, zone: x.zone, soil: x.soil, water: x.water, waterSure: x.waterSure, drainage: x.drainage, state, budget: x.budget, labour: x.labour, recentSprays: x.recentSprays, animalsOk: x.animalsOk, tenant: false, soilTest: soilTestFor(field.id) },
    guessed: ["zone", "waterSure", "drainage", "budget", "labour", "animalsOk", ...(known ? [] : (["soil"] as const)), ...((crop && stage && !planted) || (field.crop && !crop) || field.untold ? (["state"] as const) : [])],
  };
}
/** Any other piece of land the farmer wants to ask about. */
export function blank(today: string): { facts: GrowFacts; guessed: FactKey[] } {
  const x = NEW_FIELD;
  return { facts: { fieldId: "new", fieldName: { en: "" }, areaAcres: 1, district: x.district, zone: x.zone, soil: x.soil, water: x.water, waterSure: x.waterSure, drainage: x.drainage, state: { kind: "empty", readyFrom: today }, budget: x.budget, labour: x.labour, recentSprays: [], animalsOk: x.animalsOk, tenant: false }, guessed: ["zone", "soil", "water", "waterSure", "drainage", "budget", "labour", "animalsOk", "state", "areaAcres"] };
}
