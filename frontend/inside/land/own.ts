"use client";
/** The farmer's own farm: the fields marked on the map, as the rest of the site knows a field. The sample farm stands aside once there is one. */
import { useMemo } from "react";
import { useDemo } from "@/lib/store";
import type { Field, SoilRecord } from "@/lib/demo/types";
import { stageOn } from "../farm/sums";
import { type Land, land, readLand, useLand } from "../maps/land";
import { placesOf } from "./cut";

export const OWN = { farmId: "farm-empty", seasonId: "ssn-own-rabi-2026" } as const;
const MOVED = "kairos.own-farm";
/** True when the farm on the pages is the visitor's own: then nothing of the sample farm may show, not its money, its shed, its slips or its groups. */
export const useOwnFarm = () => useDemo((s) => s.farmId === OWN.farmId);
/** The own farm's season has a name of its own in lib/demo/farm.ts; in the money book it is simply this Rabi. */
export const bookSeason = (id: string) => (id === OWN.seasonId ? "ssn-rabi-2026" : id);
/** Marking a field makes the farm on every page the farmer's own. The sample can still be chosen in Settings. */
export function moveHome() {
  try { localStorage.setItem(MOVED, "1"); } catch { /* asked again next time */ }
  if (useDemo.getState().farmId !== OWN.farmId) useDemo.setState(OWN);
}
/** Fields marked before the pages knew them: once, and never against a later choice in Settings. */
export function adopt() { let done = false; try { done = localStorage.getItem(MOVED) === "1"; } catch { done = true; } if (!done && readLand().length) moveHome(); }

/** A field that is only a name and a size was saved with the stage of that day. Its crop has grown since. */
export const aged = (f: Field, today: string): Field => (f.crop && f.transplantDate && /^(paddy|rice)\b/i.test(f.crop.en) && f.stage !== "harvested" ? { ...f, stage: stageOn(f.crop.en, f.variety?.en, f.transplantDate, today) } : f);
export function fieldOf(l: Land, today: string): Field {
  const a = l.about, crop = a?.crop ?? null, planted = crop && a?.planted ? a.planted : undefined;
  return {
    id: l.id, farmId: OWN.farmId, seasonId: OWN.seasonId, name: { en: l.name }, areaAcres: Math.round(l.acres * 100) / 100, recordedAreaUnit: "acre", geometryVersion: 1, geometryUpdated: l.made.slice(0, 10),
    crop: crop ? { en: crop } : null, variety: crop && a?.variety ? { en: a.variety } : null, transplantDate: planted,
    stage: stageOn(crop, a?.variety, planted, today),
    irrigation: { en: a?.water || "Not recorded" }, soilType: { en: l.soil?.texture ? `${l.soil.texture} (from a wide map)` : "Not recorded" }, quality: "fair", ring: l.ring, untold: !a || undefined,
  };
}
/** What the farmer added to a farm. On their own farm that is every marked field, and every field that is still only a name and a size. */
export function useOwnFields(farmId: string, today: string): Field[] {
  const lands = useLand(), custom = useDemo((s) => s.customFields);
  return useMemo(() => {
    if (farmId !== OWN.farmId) return custom.filter((f) => f.farmId === farmId).map((f) => aged(f, today));
    const marked = new Set(lands.map((l) => l.id));
    return [...lands.map((l) => fieldOf(l, today)), ...custom.filter((f) => !marked.has(f.id)).map((f) => aged(f.farmId === OWN.farmId ? f : { ...f, ...OWN }, today))];
  }, [farmId, lands, custom, today]);
}
const NONE: Land[] = [];
/** The marked fields, while the farmer's own farm is the one on the pages. */
export function useMarked(): Land[] { const own = useDemo((s) => s.farmId === OWN.farmId), lands = useLand(); return own ? lands : NONE; }
/** The places the fields lie in, the one with the most land first. */
export function usePlaces() { const lands = useMarked(); return useMemo(() => placesOf(lands).map((p) => ({ ...p, name: nameOf(p.lands) })), [lands]); }
export type OwnPlace = ReturnType<typeof usePlaces>[number];
const nameOf = (lands: Land[]) => { const p = lands.find((l) => l.place)?.place; return p?.village ?? p?.mandal ?? p?.district ?? null; };

/** A wide soil map's guess for a marked field, said as a guess. */
export function soilOf(l: Land | undefined): SoilRecord[] {
  const s = l?.soil;
  if (!s) return [];
  const one = (en: string, value: number, unit: string): SoilRecord => ({ id: `${l.id}-${en}`, fieldId: l.id, kind: "coarse-estimate", property: { en }, value: String(value), unit, depthCm: "0–5", date: s.day, source: { id: "soilgrids", kind: "model-estimate", name: { en: "ISRIC SoilGrids 2.0" } } });
  return [...(s.ph !== null ? [one("pH", s.ph, "")] : []), ...(s.clay !== null ? [one("Clay content", Math.round(s.clay), "%")] : [])];
}
export { land };
