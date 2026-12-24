/** The file scripts/supply/build_outlook.py writes, and the answer the engine gives from it. */
export type PressureClass = "HIGH_PRESSURE" | "NORMAL_RANGE" | "LOW_PRESSURE" | "INSUFFICIENT_EVIDENCE";
export type SupplyCropId = "paddy" | "cotton" | "maize" | "chilli" | "groundnut" | "turmeric" | "blackgram" | "greengram"
  | "bengalgram" | "redgram" | "tomato" | "onion" | "banana" | "mango";

export interface TestResult { years: number; right: number; hit: number; base: number; pass: boolean }
export interface Mandi {
  name: string; district: string | null; years: number[];
  /** this mandi's own share of a year in each calendar month, January first */
  share: number[];
  now: { ratio: number; years: number[]; months: number; side: "heavier" | "usual" | "lighter" } | null;
}
export interface CropRecord {
  /** first month of the crop year, 1 to 12 */
  cropYearStart: number;
  fetchedAt: string | null;
  /** months (0 to 11) that usually hold half the year's arrivals; null when the test did not pass */
  rush: number[] | null;
  official: number[] | null;
  share: number[] | null;
  shareByYear: Record<string, number[]>;
  /** the months the price test looked at: the rush, or the official harvest months */
  priceMonths: number[] | null;
  dips: Record<string, { dip: number; series: number }>;
  priceByMonth: ({ mid: number; low: number; high: number; years: number } | null)[];
  tests: {
    arrivals: TestResult;
    price: TestResult & { without2020and2021?: { years: number; right: number } };
    heavierLower: { pairs: number; rho: number | null; p: number | null; pass: boolean };
  };
  mandis: Mandi[];
}
export interface SupplyData {
  builtAt: string; lastFullMonth: string;
  signs: { area: { season: string; asOf: string; unit: string; source: string; url: string; crops: Record<string, { sown: number; normal: number }> } };
  crops: Partial<Record<SupplyCropId, CropRecord>>;
}
export type OptionId = "store" | "cure" | "sellSoon" | "sellPart" | "compare" | "support" | "spread";

export interface SupplyAnswer {
  crop: SupplyCropId; district: string | null;
  /** calendar month of the harvest, 0 to 11 */
  month: number;
  cls: PressureClass;
  /** never anything else: arrivals and prices do not show what buyers want */
  demand: "DEMAND_UNKNOWN";
  /** "usual": tested and held. "not-proven": looked at, did not hold. "not-asked": the harvest is outside those months. "all-year": no single harvest season */
  price: "usual" | "not-proven" | "not-asked" | "all-year" | "no-data";
  record: CropRecord | null;
  /** newest crop year that at least a third of the mandis still have */
  newestYear: number | null;
  /** mandis in the farmer's own district with a long enough record */
  near: Mandi[];
  /** the farmer's own mandi does not follow the pattern of the whole record in this month */
  differs: boolean;
  /** outside the busy months, but this month alone holds 1.5 times an even share or more */
  edge: boolean;
  now: Mandi[];
  area: { sown: number; normal: number; pct: number } | null;
  /** how many of the measured years had a price fall of 3% or more, and the middle change */
  dips: { fell: number; of: number; middlePct: number } | null;
  options: OptionId[];
}
