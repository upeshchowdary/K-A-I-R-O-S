/**
 * Grow: the suggestion engine's contracts. Pure data shapes, no React.
 *
 * The engine answers three questions for one field, from facts about that field:
 *  1. the field is empty (or about to be): what to plant, and what to plant beside it;
 *  2. a crop is in: what can still be added beside it, and how to grow it better;
 *  3. the farm as a whole: systems that join crops with fish, ducks, bees or trees.
 * Every answer carries its reasons, its timing, its evidence and its sources; anything that
 * does not fit the field is listed with the reason, so nothing is hidden.
 */
import type { LText } from "@/lib/demo/types";
import type { Calendar, Outlook, SoilTest, WaterBudget } from "./climate";
import type { MoneyRead } from "./economics";

/** ANGRAU agro-climatic zones of Andhra Pradesh (one regional research station each). */
export type Zone = "north-coastal" | "godavari" | "krishna" | "southern" | "scarce-rainfall" | "high-altitude";
export type Soil = "clay" | "black" | "red-sandy" | "loam" | "sandy" | "saline";
export type Water = "canal" | "borewell" | "tank" | "rainfed";
/** How sure the water is through the whole crop, not only today. */
export type WaterSure = "assured" | "limited" | "none";
export type Drainage = "waterlogs" | "normal" | "drains-fast";
export type Season = "kharif" | "rabi" | "summer";

export type CropId =
  | "paddy" | "blackgram" | "greengram" | "redgram" | "bengalgram" | "cowpea" | "groundnut" | "maize" | "sorghum"
  | "sunflower" | "sesame" | "castor" | "cotton" | "chilli" | "onion" | "coriander" | "turmeric" | "sugarcane"
  | "tomato" | "okra" | "marigold" | "dhaincha" | "coconut" | "oilpalm" | "cocoa";

export type Family = "poaceae" | "fabaceae" | "asteraceae" | "pedaliaceae" | "euphorbiaceae" | "malvaceae" | "solanaceae"
  | "amaryllidaceae" | "apiaceae" | "zingiberaceae" | "arecaceae";

/** Pest and disease groups two crops can share. Sharing one is a reason to be careful, not a ban. */
export type PestGroup = "whitefly-virus" | "helicoverpa" | "spodoptera" | "fall-armyworm" | "thrips" | "stem-borer" | "wilt" | "nematode";

/** A sowing or planting window, month-day to month-day (may wrap the new year), in the zones it applies to. */
export interface SowWindow { season: Season; from: string; to: string; zones?: Zone[]; note?: LText }

export interface Crop {
  id: CropId;
  name: LText;
  family: Family;
  use: "cereal" | "pulse" | "oilseed" | "fibre" | "spice" | "vegetable" | "cash" | "flower" | "green-manure" | "plantation";
  /** field duration, sowing or transplanting to harvest */
  days: [number, number];
  height: "low" | "mid" | "tall";
  root: "shallow" | "medium" | "deep";
  fixesN: boolean;
  water: "low" | "medium" | "high";
  waterlog: "tolerant" | "some" | "none";
  shade: "tolerant" | "some" | "none";
  soils: Soil[];
  pests: PestGroup[];
  windows: SowWindow[];
  /** can be sown into the moisture a rice crop leaves behind, without irrigation */
  residualMoisture?: boolean;
  /** a rabi crop that grows on moisture stored in heavy black or clay soil after the monsoon (rabi jowar, chickpea) */
  storedMoisture?: boolean;
  perennial?: boolean;
}

export type StageKey = "fallow" | "nursery" | "transplanting" | "sown" | "tillering" | "panicle" | "flowering" | "grain-fill" | "mature" | "harvested";

/** What is on the field now. */
export type FieldState =
  | { kind: "empty"; readyFrom: string; previous?: CropId }
  | { kind: "crop"; crop: CropId; stage: StageKey; plantedOn: string; variety?: string };

export interface GrowFacts {
  fieldId: string;
  fieldName: LText;
  areaAcres: number;
  district?: string;
  zone: Zone;
  soil: Soil;
  water: Water;
  waterSure: WaterSure;
  drainage: Drainage;
  state: FieldState;
  /** money and hands the farmer can put in; the farmer's own choice, never inferred */
  budget: "low" | "medium" | "high";
  labour: "family" | "some-hired" | "hired";
  /** active ingredients sprayed on this field in the last 30 days (from the input records) */
  recentSprays: string[];
  /** the farm keeps, or will keep, animals (fish, ducks, bees): a yes needs daily care */
  animalsOk: boolean;
  /** the farmer leases this field (koulu): long-term changes need the landowner's agreement */
  tenant?: boolean;
  /** latest soil test card values, when there is one */
  soilTest?: SoilTest;
  /** the next days' forecast and official alerts for the field's area */
  outlook?: Outlook;
}

export type EvidenceLevel = "ap-recommended" | "india-trials" | "abroad-proven" | "traditional" | "mixed";
export interface SourceLink { title: string; url: string; year?: number }

/** A row pattern for the field diagram: repeated left to right. */
export interface Layout {
  kind: "rows" | "border" | "trench" | "broadcast" | "canopy" | "none";
  /** for rows: the repeating unit, e.g. ["main" x8, "with" x1] */
  unit?: ("main" | "with" | "gap")[];
  note: LText;
}

/** When a practice can start, relative to the host crop. */
export type Timing =
  | { kind: "days-after-planting"; from: number; to: number }
  | { kind: "stage"; stages: StageKey[] }
  | { kind: "with-sowing" } // sown together with the main crop (or within `graceDays` of it)
  | { kind: "before-sowing"; leadDays: number } // must be ready before the main crop goes in
  | { kind: "window"; windows: SowWindow[] } // a calendar window of its own
  | { kind: "growing" } // while the crop is actively growing (not in the nursery, not near harvest)
  | { kind: "any" };

/** −2 … +2: how a practice changes something, from the farmer's side (+ is better for them). */
export type Effect = -2 | -1 | 0 | 1 | 2;

export interface Practice {
  id: string;
  kind: "intercrop" | "relay" | "border" | "trap" | "integration" | "method" | "system" | "adapted";
  title: LText;
  /** one sentence a farmer understands */
  gist: LText;
  origin: { where: LText; flagNote?: LText };
  /** the crops this practice is for; empty = for an empty field (it brings its own crop) */
  hosts: CropId[];
  forEmptyField?: boolean;
  /** crops (or animals, by name) added */
  adds: { crops?: CropId[]; other?: LText };
  timing: Timing;
  graceDays?: number;
  /** for a relay: the partner must be sown in one of these seasons (rice-fallow pulses go in at rabi) */
  companionSeasons?: Season[];
  needs: {
    zones?: Zone[];
    soils?: Soil[];
    water?: Water[];
    waterSure?: WaterSure[];
    drainage?: Drainage[];
    minAcres?: number;
    animals?: boolean;
    labour?: "low" | "medium" | "high";
    capital: "none" | "low" | "medium" | "high";
    /** sprays that make this practice unsafe (e.g. fish-toxic insecticides), matched by active ingredient or brand */
    noSprays?: string[];
    /** who those sprays harm, for the reason text */
    sprayHarms?: "fish" | "ducks" | "bees";
    /** the host must be at least this old (years), e.g. cocoa needs adult palms for shade */
    hostAgeYears?: Partial<Record<CropId, number>>;
    /** pays back over years or needs the landowner's papers (trenches, ponds, drip subsidy, tree crops) */
    longTerm?: boolean;
  };
  layout: Layout;
  changes: { yield: Effect; cost: Effect; labour: Effect; water: Effect; risk: Effect; extra: Effect };
  /** the numbers behind `changes`, each with where it was measured */
  numbers: LText[];
  steps: { when: LText; what: LText }[];
  risks: LText[];
  legal?: LText;
  conflictsWith?: string[];
  evidence: EvidenceLevel;
  sources: SourceLink[];
  /** for "adapted": the original idea and why it was changed for Andhra Pradesh */
  adaptedFrom?: { idea: LText; why: LText; use: string };
  /** an in-app page that goes deeper */
  link?: { href: string; label: LText };
}

export type Verdict = "good" | "can-work" | "poor" | "no";
export interface Reason { tone: "plus" | "minus" | "stop"; text: LText }
export interface PairFit { a: CropId; b: CropId; score: number; verdict: Verdict; reasons: Reason[] }

export type When =
  | { kind: "now"; until?: string }
  | { kind: "soon"; from: string }
  | { kind: "next"; from: string }
  | { kind: "missed" };

export interface Suggestion {
  practice: Practice;
  score: number;
  when: When;
  fit: Reason[];
  cautions: Reason[];
  pair?: PairFit;
}

export interface PlantPlan {
  crop: CropId;
  score: number;
  sowFrom: string;
  sowTo: string;
  harvestBy: [string, string];
  fit: Reason[];
  cautions: Reason[];
  /** the best tested companion system for this crop, if any fits the field */
  with?: Suggestion;
  /** a companion the plant traits point to, when no tested system exists; labelled as such */
  traitPair?: PairFit;
  /** the crop's season on this field: stages, water budget and the climate it meets */
  climate?: { cal: Calendar; water: WaterBudget | null; heatAtFlower: number | null; heatLimit: number | null; place: string; coverPct: number | null };
  /** official price, Andhra Pradesh yield and CACP cost per acre; information, not a ranking input */
  money?: MoneyRead | null;
  /** popular Andhra Pradesh varieties for this crop and season, with their durations */
  varieties?: { name: string; days: [number, number]; notes: string }[];
}

/** the crop in the field, read against its biology, the climate normals and the forecast */
export interface CropNow {
  crop: CropId;
  /** the variety the duration came from, when it was recognised */
  variety: string | null;
  day: number;
  cal: Calendar;
  stage: "not-sown" | "establishing" | "growing" | "flowering" | "ripening" | "done";
  next: { name: string; from: string; to: string; why: string } | null;
  water: WaterBudget | null;
  heatLimit: number | null;
  risks: Reason[];
  outlook: Reason[];
}

export interface NotHere { practice: Practice; reasons: Reason[] }
export interface Conflict { a: string; b: string; why: LText; season: "this" | "next" }

export interface Advice {
  facts: GrowFacts;
  mode: "empty" | "growing" | "ending";
  /** for a crop near harvest: when the field is expected to be free */
  freeFrom?: string;
  now: Suggestion[];
  later: Suggestion[];
  plant: PlantPlan[];
  /** crops that open a sowing window now but cannot go on this field, with the reason */
  plantBlocked: { crop: CropId; reasons: Reason[] }[];
  notHere: NotHere[];
  conflicts: Conflict[];
  assumptions: LText[];
  crop?: CropNow;
  climate: { place: string | null; level: "district" | "zone" | null; station: { name: string; period: string; url: string } | null; outlookPlace: string | null };
}
