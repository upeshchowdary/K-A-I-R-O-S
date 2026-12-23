"use client";
/**
 * Grow data adapter: the only module the Grow page reads from.
 *
 * Today (demo): field facts come from the sample fields plus lib/demo/grow.ts (marked assumed); the
 * engine (lib/grow/engine.ts) runs in the browser on today's date in India.
 * Live (when the backend serves GET /api/v1/fields/{id}/grow): return the same `Advice` from the
 * server, built from the farm twin, the input records and the reviewed knowledge base; the page
 * does not change.
 */
import { useMemo } from "react";
import { useLiveWeather } from "@/lib/data/live";
import { DEFAULT_POINT } from "@/lib/weather";
import { SOIL } from "@/lib/demo/farm";
import { districtPoint } from "@/lib/grow/agro-data";
import type { Outlook, SoilTest } from "@/lib/grow/climate";
import type { Field, Result, SourceRef } from "@/lib/demo/types";
import { useFields } from "@/lib/data";
import { FIELD_EXTRA, NEW_FIELD, type FieldExtra } from "@/lib/demo/grow";
import { advise, ADAPTED, pairFit } from "@/lib/grow/engine";
import { CROPS, MAIN_CROPS } from "@/lib/grow/crops";
import { DISTRICTS, DISTRICT_ZONE, ZONES } from "@/lib/grow/zones";
import type { Advice, CropId, FieldState, GrowFacts, StageKey } from "@/lib/grow/types";

export const GROW_SOURCE: SourceRef = {
  id: "grow-kb", kind: "reviewed-guidance",
  name: { en: "KAIROS Grow knowledge base (researched 23 Dec 2026; sources on each card)" },
  note: { en: "Rules and sources are fixed and shown; nothing here is written by an AI model." },
};

/** which facts the farmer recorded, and which are starting guesses to confirm */
export type FactKey = "zone" | "soil" | "water" | "waterSure" | "drainage" | "budget" | "labour" | "animalsOk" | "tenant" | "state";
export interface GrowField { id: string; name: GrowFacts["fieldName"]; facts: GrowFacts; assumed: FactKey[] }

/** today's calendar date in India */
export function todayIST(now = new Date()): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kolkata", year: "numeric", month: "2-digit", day: "2-digit" }).format(now);
}

const STAGES: StageKey[] = ["fallow", "nursery", "transplanting", "sown", "tillering", "panicle", "flowering", "grain-fill", "mature", "harvested"];
function cropIdOf(name: string | undefined): CropId | null {
  if (!name) return null;
  const n = name.toLowerCase();
  return (Object.keys(CROPS) as CropId[]).find((id) => n.startsWith(CROPS[id].name.en.toLowerCase().split(" ")[0]!)) ?? null;
}

/** the latest soil test card for a field: pH and salinity (EC), when recorded */
export function soilTestFor(fieldId: string): SoilTest | undefined {
  const lab = SOIL.filter((s) => s.fieldId === fieldId && s.kind === "lab-sample").sort((a, b) => b.date.localeCompare(a.date));
  const val = (name: RegExp) => { const r = lab.find((s) => name.test(s.property.en)); const n = r ? Number(r.value) : NaN; return Number.isFinite(n) ? n : undefined; };
  const t: SoilTest = { ph: val(/^pH$/i), ecDsM: val(/^(EC|electrical conductivity|salinity)/i) };
  return t.ph == null && t.ecDsM == null ? undefined : t;
}

/** the next days' forecast for the field's district (or the sample farm's area), as the engine reads it */
export function useGrowOutlook(district: string | undefined): { outlook: Outlook | undefined; status: "loading" | "ready" | "error" } {
  const pt = districtPoint(district) ?? DEFAULT_POINT;
  const w = useLiveWeather(pt.lat, pt.lon);
  const outlook = useMemo<Outlook | undefined>(() => (w.data ? {
    place: district ? `${district} district` : "the sample farm's area",
    days: w.data.days.map((x) => ({ date: x.date, tMax: x.tMax, tMin: x.tMin, rainMm: x.rainMm, rainProb: x.rainProb, windKmh: x.windKmh })),
    alerts: w.data.alerts.map((a) => ({ title: a.title, level: a.level })),
  } : undefined), [w.data, district]);
  return { outlook, status: w.status };
}

function factsFor(field: Field, extra: FieldExtra, today: string): GrowFacts {
  const crop = cropIdOf(field.crop?.en);
  const planted = field.transplantDate ?? field.sowDate;
  const stage = (STAGES as string[]).includes(field.stage) ? (field.stage as StageKey) : "sown";
  const state: FieldState = crop && planted && stage !== "harvested"
    ? { kind: "crop", crop, stage, plantedOn: planted }
    : { kind: "empty", readyFrom: today, previous: crop ?? extra.previous };
  return {
    fieldId: field.id, fieldName: field.name, areaAcres: field.areaAcres, district: extra.district, zone: extra.zone, soil: extra.soil,
    water: extra.water, waterSure: extra.waterSure, drainage: extra.drainage, state, budget: extra.budget, labour: extra.labour,
    recentSprays: extra.recentSprays, animalsOk: extra.animalsOk, tenant: false, soilTest: soilTestFor(field.id),
  };
}

/** the farm's fields as Grow sees them, plus a blank field the farmer can describe */
export function useGrowFields(): Result<GrowField[]> {
  const fields = useFields();
  const data = useMemo(() => {
    const today = todayIST();
    const out: GrowField[] = (fields.data ?? []).map((f) => {
      const extra = FIELD_EXTRA[f.id] ?? NEW_FIELD;
      return { id: f.id, name: f.name, facts: factsFor(f, extra, today), assumed: ["zone", "waterSure", "drainage", "budget", "labour", "animalsOk"] as FactKey[] };
    });
    return out;
  }, [fields.data]);
  return { status: data.length ? "ok" : "empty", data, source: GROW_SOURCE, demoOnly: true };
}

export function blankField(today = todayIST()): GrowField {
  const e = NEW_FIELD;
  return {
    id: "new", name: { en: "A field you describe" },
    facts: { fieldId: "new", fieldName: { en: "A field you describe" }, areaAcres: 1, district: e.district, zone: e.zone, soil: e.soil, water: e.water, waterSure: e.waterSure, drainage: e.drainage, state: { kind: "empty", readyFrom: today }, budget: e.budget, labour: e.labour, recentSprays: [], animalsOk: e.animalsOk },
    assumed: ["zone", "soil", "water", "waterSure", "drainage", "budget", "labour", "animalsOk", "state"],
  };
}

/** the engine's answer for one set of facts */
export function useGrowAdvice(facts: GrowFacts | null, today = todayIST()): Result<Advice> {
  const data = useMemo(() => (facts ? advise(facts, today) : null), [facts, today]);
  if (!data) return { status: "empty", data: null, demoOnly: true };
  return { status: "ok", data, source: GROW_SOURCE, asOf: today, assumptions: data.assumptions, demoOnly: true };
}

export const usePairCheck = (a: CropId, b: CropId) => useMemo(() => pairFit(a, b), [a, b]);

export const growChoices = {
  districts: DISTRICTS, districtZone: DISTRICT_ZONE, zones: ZONES, crops: MAIN_CROPS, cropInfo: CROPS, adapted: ADAPTED,
  stages: ["nursery", "transplanting", "sown", "tillering", "panicle", "flowering", "grain-fill", "mature"] as StageKey[],
};
