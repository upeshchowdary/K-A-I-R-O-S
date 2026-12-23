/**
 * Grow fixtures: the facts the suggestion engine needs that the sample fields do not record yet
 * (zone, drainage, how sure the water is, money and hands, recent sprays). Each one is marked as
 * assumed, so the page asks the farmer to correct it. Synthetic, like the rest of lib/demo.
 */
import type { Drainage, Soil, Water, WaterSure, Zone } from "@/lib/grow/types";
import type { SoilTest } from "@/lib/grow/climate";
import { SOIL } from "./farm";

export interface FieldExtra {
  zone: Zone; district?: string; soil: Soil; water: Water; waterSure: WaterSure; drainage: Drainage;
  budget: "low" | "medium" | "high"; labour: "family" | "some-hired" | "hired"; animalsOk: boolean;
  /** sample spray records (active ingredient) from the last 30 days */
  recentSprays: string[];
  /** the crop before this one, for rotation */
  previous?: "paddy" | "groundnut";
}

export const FIELD_EXTRA: Record<string, FieldExtra> = {
  "fld-canal": { zone: "krishna", soil: "clay", water: "canal", waterSure: "assured", drainage: "normal", budget: "medium", labour: "some-hired", animalsOk: true, recentSprays: [], previous: "paddy" },
  "fld-east": { zone: "krishna", soil: "clay", water: "canal", waterSure: "limited", drainage: "normal", budget: "medium", labour: "some-hired", animalsOk: true, recentSprays: ["Chlorpyrifos 20% EC (sample record)"], previous: "paddy" },
  "fld-north": { zone: "krishna", soil: "black", water: "canal", waterSure: "assured", drainage: "normal", budget: "medium", labour: "some-hired", animalsOk: true, recentSprays: [], previous: "paddy" },
  "fld-palm": { zone: "krishna", soil: "clay", water: "canal", waterSure: "limited", drainage: "waterlogs", budget: "low", labour: "family", animalsOk: true, recentSprays: [], previous: "paddy" },
  "fld-groundnut": { zone: "scarce-rainfall", soil: "red-sandy", water: "borewell", waterSure: "limited", drainage: "drains-fast", budget: "low", labour: "family", animalsOk: false, recentSprays: [], previous: "groundnut" },
};

/** a new field the farmer describes: neutral starting facts, every one to be confirmed */
export const NEW_FIELD: FieldExtra = { zone: "krishna", district: "Guntur", soil: "loam", water: "borewell", waterSure: "limited", drainage: "normal", budget: "medium", labour: "family", animalsOk: false, recentSprays: [] };

/** the latest soil test card for a field: pH and salinity (EC), when recorded */
export function soilTestFor(fieldId: string): SoilTest | undefined {
  const lab = SOIL.filter((s) => s.fieldId === fieldId && s.kind === "lab-sample").sort((a, b) => b.date.localeCompare(a.date));
  const val = (name: RegExp) => { const r = lab.find((s) => name.test(s.property.en)); const n = r ? Number(r.value) : NaN; return Number.isFinite(n) ? n : undefined; };
  const t: SoilTest = { ph: val(/^pH$/i), ecDsM: val(/^(EC|electrical conductivity|salinity)/i) };
  return t.ph == null && t.ecDsM == null ? undefined : t;
}
