/** Where a crop stands today, in the library's stage words. Pure, so tests can walk real cases. */
import { CROPS } from "@/lib/grow/crops";
import type { CropId } from "@/lib/grow/types";
import type { CropTag, StageTag } from "./types";

/** field days from planting (from transplanting for paddy) to harvest: the middle of the Grow engine's range */
const GROW_ID: Partial<Record<CropTag, CropId>> = {
  paddy: "paddy", groundnut: "groundnut", maize: "maize", blackgram: "blackgram", greengram: "greengram", chickpea: "bengalgram", redgram: "redgram",
  cotton: "cotton", chilli: "chilli", turmeric: "turmeric", tomato: "tomato",
};
function fieldDays(c: CropTag): number | undefined {
  const d = GROW_ID[c] ? CROPS[GROW_ID[c]].days : undefined;
  return d ? (d[0] + d[1]) / 2 : undefined;
}

export interface FieldState { crop: CropTag | null; stage?: string; plantedOn?: string }
export interface SeasonNow { crop: CropTag | null; day: number | null; stages: StageTag[]; /** the record is older than the crop can live */ overdue: boolean }

const RECORDED: Record<string, StageTag[]> = {
  fallow: ["before-sowing"], nursery: ["nursery", "before-sowing"], transplanting: ["early"], sown: ["early"], tillering: ["early"], panicle: ["flowering"],
  flowering: ["flowering"], "grain-fill": ["ripening"], mature: ["harvest"], harvested: ["storage", "before-sowing"],
};
/** a farmer plans about two weeks ahead, so the next stage counts once it is that near */
const LOOK_AHEAD = 14;

const at = (day: number, total: number): StageTag =>
  day < total * 0.5 ? "early" : day < total * 0.72 ? "flowering" : day < total * 0.92 ? "ripening" : "harvest";

export function seasonNow(f: FieldState, today: string): SeasonNow {
  if (!f.crop) return { crop: null, day: null, stages: ["before-sowing"], overdue: false };
  const recorded = RECORDED[f.stage ?? ""] ?? [];
  if (f.stage === "harvested") return { crop: f.crop, day: null, stages: recorded, overdue: false };
  const total = fieldDays(f.crop);
  const day = f.plantedOn ? Math.round((Date.parse(today) - Date.parse(f.plantedOn)) / 86_400_000) : NaN;
  // no date, a date typed in the future, or a tree crop: trust what the farmer recorded
  if (!total || !Number.isFinite(day) || day < 0) return { crop: f.crop, day: null, stages: recorded, overdue: false };
  if (day > total * 1.3) return { crop: f.crop, day, stages: ["harvest", "storage", "before-sowing"], overdue: true };
  return { crop: f.crop, day, stages: [...new Set([at(day, total), at(day + LOOK_AHEAD, total)])], overdue: false };
}

const NAMES: [RegExp, CropTag][] = [
  [/paddy|rice/i, "paddy"], [/chill?i|mirchi/i, "chilli"], [/cotton/i, "cotton"], [/groundnut|peanut/i, "groundnut"], [/maize|corn/i, "maize"],
  [/black ?gram|urad/i, "blackgram"], [/green ?gram|moong/i, "greengram"], [/bengal ?gram|chickpea/i, "chickpea"], [/red ?gram|pigeon/i, "redgram"],
  [/turmeric/i, "turmeric"], [/tomato/i, "tomato"], [/banana/i, "banana"], [/mango/i, "mango"],
];
export const cropTagOf = (name: string | undefined | null): CropTag | null => (name ? NAMES.find(([re]) => re.test(name))?.[1] ?? null : null);
