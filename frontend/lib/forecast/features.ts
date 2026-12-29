/**
 * What the price outlook reads from the reported history of one mandi price series. The same code as
 * scripts/prices/outlook_features.py, which the model was trained and tested with; tests/unit/forecast-parity.test.ts
 * holds the two together. Change one, change both, and train again.
 *
 * Days are Python ordinals (day 1 = 1 January of year 1), prices rupees per quintal. An outlook made on day D
 * reads only reports dated D-1 or earlier, and nothing older than 90 days.
 */

export const LOOKBACK = 90;
export const FRESH = 7;
export const MIN_28 = 5;
export const MIN_90 = 10;
export const TOLERANCE = 3;
export const HORIZONS = [1, 3, 7, 14] as const;
export type Horizon = (typeof HORIZONS)[number];
export const FEATURES = [
  "log_last", "age", "n7", "n28", "n90", "med7", "med28", "med90", "hi28", "lo28",
  "r1", "r2", "r3", "r5", "gap1", "spread", "step28", "same10",
  "crop_level", "crop_n", "crop_since", "crop_move7", "crop_move28", "doy_sin", "doy_cos",
] as const;
const MOVES = [1, 2, 3, 4, 5, 6, 7, 28];
const MIN_SERIES = 3;
/** a last price this many times off the mandi's own last three reports, or off the crop's level across mandis, is a slip or another unit */
const OWN_FACTOR = 4, CROP_FACTOR = 5;

/** reports in date order; NaN where the mandi gave no lowest or highest price */
export interface Series { days: number[]; modal: number[]; low: number[]; high: number[] }
export interface Context { level: number; n: number; moves: Record<number, number> }

const EPOCH_ORDINAL = 719_163;
export const ordinal = (iso: string) => Date.parse(`${iso}T00:00:00Z`) / 86_400_000 + EPOCH_ORDINAL;
export const isoDay = (day: number) => new Date((day - EPOCH_ORDINAL) * 86_400_000).toISOString().slice(0, 10);

/** index of the first value >= x in a sorted list */
export function lowerBound(sorted: readonly number[], x: number): number {
  let a = 0, b = sorted.length;
  while (a < b) {
    const m = (a + b) >> 1;
    if (sorted[m]! < x) a = m + 1; else b = m;
  }
  return a;
}

export function median(values: readonly number[]): number {
  if (!values.length) return NaN;
  const s = [...values].sort((p, q) => p - q), n = s.length;
  return n % 2 ? s[n >> 1]! : (s[(n >> 1) - 1]! + s[n >> 1]!) / 2;
}

export function enough(days: readonly number[], issue: number): boolean {
  const end = lowerBound(days, issue);
  return end > 0 && issue - days[end - 1]! <= FRESH
    && end - lowerBound(days, issue - 27) >= MIN_28 && end - lowerBound(days, issue - 89) >= MIN_90;
}

/** crop-wide figures for one issue day, from every series of the crop with a recent report */
export function cropContext(series: readonly Series[], issue: number): Context {
  const known = (s: Series, day: number) => {
    const at = lowerBound(s.days, day) - 1;
    return at >= 0 && day - s.days[at]! <= FRESH ? Math.log(s.modal[at]!) : NaN;
  };
  const now = series.map((s) => known(s, issue));
  const have = now.filter((v) => !Number.isNaN(v));
  const moves: Record<number, number> = {};
  for (const k of MOVES) {
    const change = series.map((s, i) => now[i]! - known(s, issue - k)).filter((v) => !Number.isNaN(v));
    moves[k] = change.length >= MIN_SERIES ? median(change) : NaN;
  }
  return { level: have.length >= MIN_SERIES ? median(have) : NaN, n: have.length, moves };
}

/** whether the last price looks like a slip, judged only by what was reported before `issue` */
export function outOfLine(s: Series, issue: number, ctx: Context): boolean {
  const end = lowerBound(s.days, issue), start = lowerBound(s.days, issue - 89), last = s.modal[end - 1]!;
  const before = s.modal.slice(Math.max(start, end - 4), end - 1);
  const off = (ref: number, factor: number) => last > ref * factor || last < ref / factor;
  return off(median(before), OWN_FACTOR) || off(Math.exp(ctx.level), CROP_FACTOR); // NaN (nothing to compare with) is never off
}

/** the feature values in FEATURES order; the caller has checked `enough` */
export function featureRow(s: Series, issue: number, ctx: Context): number[] {
  const { days, modal } = s;
  const end = lowerBound(days, issue), start = lowerBound(days, issue - 89), i28 = lowerBound(days, issue - 27);
  const last = modal[end - 1]!, lp = Math.log(last), age = issue - days[end - 1]!;
  const p7 = modal.slice(lowerBound(days, issue - 6), end), p28 = modal.slice(i28, end);
  const back = (k: number) => (end - 1 - k >= start ? Math.log(modal[end - 1 - k]!) - lp : NaN);
  let steps = 0, stepN = 0;
  for (let j = Math.max(i28, start + 1); j < end; j++) { steps += Math.abs(Math.log(modal[j]! / modal[j - 1]!)); stepN++; }
  let same = 0, sameN = 0;
  for (let j = Math.max(start + 1, end - 10); j < end; j++) { if (modal[j] === modal[j - 1]) same++; sameN++; }
  const lo = s.low[end - 1]!, hi = s.high[end - 1]!, turn = (2 * Math.PI * (issue % 365.25)) / 365.25;
  const values = [
    lp, age, p7.length, end - i28, end - start,
    p7.length ? Math.log(median(p7)) - lp : NaN, Math.log(median(p28)) - lp, Math.log(median(modal.slice(start, end))) - lp,
    Math.log(Math.max(...p28)) - lp, Math.log(Math.min(...p28)) - lp,
    back(1), back(2), back(3), back(5),
    end - 2 >= start ? days[end - 1]! - days[end - 2]! : NaN,
    (hi - lo) / last, stepN ? steps / stepN : NaN, sameN ? same / sameN : NaN,
    lp - ctx.level, ctx.n, age === 1 ? 0 : ctx.moves[age - 1]!, ctx.moves[7]!, ctx.moves[28]!, Math.sin(turn), Math.cos(turn),
  ];
  // rounded as in Python, so that a last-digit difference never crosses a tree split
  return values.map((v) => Math.floor(v * 1e9 + 0.5) / 1e9);
}

export type BaselineMethod = "LAST_OBSERVED" | "SEASONAL_NAIVE_7" | "ROLLING_MEDIAN_28";

/** the simple methods the model has to beat; NaN when a method has nothing to go on */
export function baseline(method: BaselineMethod, s: Series, issue: number, h: number): number {
  const end = lowerBound(s.days, issue);
  if (method === "LAST_OBSERVED") return s.modal[end - 1] ?? NaN;
  if (method === "ROLLING_MEDIAN_28") return median(s.modal.slice(lowerBound(s.days, issue - 27), end));
  for (let k = 1; k <= 4; k++) {
    const day = issue + h - 7 * k;
    if (day >= issue) continue;
    const at = lowerBound(s.days, day);
    if (at < end && s.days[at] === day) return s.modal[at]!;
  }
  return NaN;
}
