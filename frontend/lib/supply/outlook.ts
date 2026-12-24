/**
 * F08 supply outlook. From the tested record of one crop: does this harvest fall in the months when
 * mandis usually fill up, and were prices usually lower then? Rules: docs/models/f08-supply-outlook.md.
 * It never says what buyers will want (nobody publishes that) and never promises a price.
 */
import { SUPPLY_CROPS, supplyDistrict } from "./crops";
import type { CropRecord, OptionId, SupplyAnswer, SupplyCropId, SupplyData } from "./types";

/** a month holding less than half an even twelfth of the year is a quiet one */
const EVEN = 1 / 12, QUIET = EVEN / 2, BUSY = EVEN * 1.5;

/** month (0 to 11) of "2027-02", "2027-02-14" or a month name; null when it is none of these */
export function harvestMonth(raw: unknown): number | null {
  if (typeof raw !== "string") return null;
  const iso = /^\d{4}-(\d{2})(?:-(\d{2}))?$/.exec(raw.trim());
  if (iso) {
    const m = Number(iso[1]) - 1, day = Number(iso[2] ?? 1);
    return m >= 0 && m <= 11 && day >= 1 && day <= new Date(Date.UTC(2024, m + 1, 0)).getUTCDate() ? m : null;
  }
  // whole names only: "market" is not March
  const named = MONTH_NAME.exec(raw);
  return named ? MONTHS.indexOf(named[1]!.slice(0, 3).toLowerCase()) : null;
}
const MONTHS = "jan feb mar apr may jun jul aug sep oct nov dec".split(" ");
export const MONTH_NAME = /\b(jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sept?(?:ember)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)\b/i;

/** one mandi's own busiest months: the shortest run of up to 4 that holds half its year, or null */
export function ownRush(share: number[]): number[] | null {
  for (let n = 1; n <= 4; n++) {
    const runs = share.map((_, s) => Array.from({ length: n }, (_, i) => (s + i) % 12));
    const held = (run: number[]) => run.reduce((sum, m) => sum + share[m]!, 0);
    const best = runs.reduce((a, b) => (held(b) > held(a) ? b : a));
    if (held(best) >= 0.5) return best;
  }
  return null;
}

function options(crop: SupplyCropId, busy: boolean): OptionId[] {
  const { keeps } = SUPPLY_CROPS[crop];
  const first: OptionId[] = keeps === "dry" ? ["store", "sellPart"] : keeps === "weeks" ? ["cure", "sellPart"] : ["sellSoon"];
  return [...(crop === "paddy" ? ["support" as const] : []), ...(busy || keeps === "days" ? first : first.slice(1)), "compare", "spread"];
}

export function supplyOutlook(data: SupplyData, crop: SupplyCropId, district: string | null, month: number): SupplyAnswer {
  const r: CropRecord | null = data.crops[crop] ?? null;
  const proven = !!r?.tests.arrivals.pass && !!r.rush && !!r.share;
  const inRush = proven && r!.rush!.includes(month);
  const cls = !proven ? "INSUFFICIENT_EVIDENCE" : inRush ? "HIGH_PRESSURE" : r!.share![month]! < QUIET ? "LOW_PRESSURE" : "NORMAL_RANGE";
  const near = r && district ? r.mandis.filter((m) => supplyDistrict(m.district) === district) : [];
  const own = near.length ? near.reduce((s, m) => s + m.share[month]!, 0) / near.length : null;
  // Banaganapalli's Bengal gram does not come when Kurnool's does: the farmer's own mandi outweighs the average
  const differs = proven && own !== null && (inRush ? own < EVEN : own >= BUSY);
  const measured = Object.values(r?.dips ?? {}).map((v) => v.dip).sort((a, b) => a - b);
  const mid = measured.length ? (measured[(measured.length - 1) >> 1]! + measured[measured.length >> 1]!) / 2 : null;
  // one mandi still reporting does not keep a record of nineteen fresh
  const years = Object.keys(r?.shareByYear ?? {}).map(Number).filter((y) => r!.mandis.filter((m) => m.years.includes(y)).length * 3 >= r!.mandis.length);
  const area = data.signs.area.crops[crop];
  return {
    crop, district, month, cls: differs ? "INSUFFICIENT_EVIDENCE" : cls, demand: "DEMAND_UNKNOWN",
    price: r && !r.priceMonths && r.priceByMonth.some(Boolean) ? "all-year" : !r?.priceMonths || !measured.length ? "no-data" : !r.priceMonths.includes(month) ? "not-asked" : r.tests.price.pass ? "usual" : "not-proven",
    record: r,
    newestYear: years.length ? Math.max(...years) : null,
    near, differs, edge: proven && !inRush && !differs && r!.share![month]! >= BUSY,
    now: r ? r.mandis.filter((m) => m.now) : [],
    area: area ? { ...area, pct: Math.round((area.sown / area.normal) * 100) } : null,
    dips: mid === null ? null : { fell: measured.filter((x) => x <= 0.97).length, of: measured.length, middlePct: Math.round((mid - 1) * 100) },
    options: options(crop, inRush || !proven || differs),
  };
}

/** crop months in the order the crop year runs, so a rush over New Year is not cut in two */
export const seasonOrder = (r: CropRecord): number[] => Array.from({ length: 12 }, (_, i) => (r.cropYearStart - 1 + i) % 12);
