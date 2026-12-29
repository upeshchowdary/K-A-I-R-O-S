"use client";
/**
 * Grow data adapter: the only module the Grow page reads from.
 *
 * Now: a field's facts are made in inside/farm/year.ts (factsOf), with what is only guessed marked; the
 * engine (lib/grow/engine.ts) runs in the browser on today's date in India.
 * Live (when the backend serves GET /api/v1/fields/{id}/grow): return the same `Advice` from the
 * server, built from the farm twin, the input records and the reviewed knowledge base; the page
 * does not change.
 */
import { useMemo } from "react";
import { useLiveWeather } from "@/lib/data/live";
import { DEFAULT_POINT } from "@/lib/weather";
import { districtPoint } from "@/lib/grow/agro-data";
import type { Outlook } from "@/lib/grow/climate";
import type { Result, SourceRef } from "@/lib/demo/types";
import type { Land } from "@/inside/maps/land";
import { NEW_FIELD, type FieldExtra } from "@/lib/demo/grow";
import { advise, ADAPTED, pairFit } from "@/lib/grow/engine";
import { yearPlansFor, type YearPlan } from "@/lib/grow/sequence";
import { CROPS, MAIN_CROPS } from "@/lib/grow/crops";
import { DISTRICTS, DISTRICT_ZONE, ZONES } from "@/lib/grow/zones";
import type { Advice, CropId, GrowFacts, StageKey } from "@/lib/grow/types";

export const GROW_SOURCE: SourceRef = {
  id: "grow-kb", kind: "reviewed-guidance",
  name: { en: "KAIROS Grow knowledge base (researched 23 Dec 2026; sources on each card)" },
  note: { en: "Rules and sources are fixed and shown; nothing here is written by an AI model." },
};

/** today's calendar date in India */
export function todayIST(now = new Date()): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kolkata", year: "numeric", month: "2-digit", day: "2-digit" }).format(now);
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

/** Starting facts for a marked field: its real district, its soil from the wide map, its water as the farmer said. All still to be checked. */
export function groundOf(l: Land): FieldExtra {
  const said = l.place?.district ?? "", district = DISTRICTS.find((d) => d.toLowerCase() === said.toLowerCase()), soil = l.soil?.texture?.toLowerCase() ?? "", water = l.about?.water ?? "";
  return { ...NEW_FIELD, ...(district ? { district, zone: DISTRICT_ZONE[district]! } : {}), ...(soil ? { soil: /clay$/.test(soil) ? "clay" as const : /^(sand|loamy sand)$/.test(soil) ? "sandy" as const : "loam" as const } : {}), ...(/canal/i.test(water) ? { water: "canal" as const } : /rain/i.test(water) ? { water: "rainfed" as const } : {}) };
}

/** the engine's answer for one set of facts */
export function useGrowAdvice(facts: GrowFacts | null, today = todayIST()): Result<Advice> {
  const data = useMemo(() => (facts ? advise(facts, today) : null), [facts, today]);
  if (!data) return { status: "empty", data: null, demoOnly: true };
  return { status: "ok", data, source: GROW_SOURCE, asOf: today, assumptions: data.assumptions, demoOnly: true };
}

/** the best crop sequences for the next twelve months on this field */
export function useYearPlans(a: Advice | null, today = todayIST()): YearPlan[] {
  return useMemo(() => (a ? yearPlansFor(a, today) : []), [a, today]);
}

export const usePairCheck = (a: CropId, b: CropId) => useMemo(() => pairFit(a, b), [a, b]);

export const growChoices = {
  districts: DISTRICTS, districtZone: DISTRICT_ZONE, zones: ZONES, crops: MAIN_CROPS, cropInfo: CROPS, adapted: ADAPTED,
  stages: ["nursery", "transplanting", "sown", "tillering", "panicle", "flowering", "grain-fill", "mature"] as StageKey[],
};
