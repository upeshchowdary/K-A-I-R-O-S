/** Comparing plans: the sums and rules, with money in whole paise. The figures behind each way of farming are samples; this file only scales them to the farmer's land and holds them against the farmer's limits. */
import type { Scenario, ScenarioOption } from "@/lib/demo/decide";
import { divRound, type Paise } from "@/lib/format";

export interface Limits { cash: Paise; waterMm: number; labourDays: number }
export type Break = "cash" | "water" | "labour";
/** What a plan needs more of than the farmer has. Money and water stop a plan; work that is short is a warning. */
export const breaks = (o: Pick<ScenarioOption, "cashNeed" | "waterMm" | "labourDays">, l: Limits): Break[] => [...(o.cashNeed > l.cash ? ["cash" as const] : []), ...(o.waterMm > l.waterMm ? ["water" as const] : []), ...(o.labourDays > l.labourDays ? ["labour" as const] : [])];
/** Money and work grow with the land. Water is a depth on the field, so it stays the same. Land is counted in cents, so nothing is multiplied as a fraction. */
export function scaleTo(o: ScenarioOption, cents: number, baseCents: number): ScenarioOption {
  const money = (p: Paise) => divRound(p * cents, baseCents * 100) * 100 as Paise; // whole rupees: a paisa here would be a false promise
  return { ...o, margin: { p10: money(o.margin.p10), p50: money(o.margin.p50), p90: money(o.margin.p90) }, cashNeed: money(o.cashNeed), labourDays: o.labourDays ? Math.max(1, Math.round((o.labourDays * cents) / baseCents)) : 0 };
}
export const centsOf = (acres: number[]) => acres.reduce((a, x) => a + Math.round(x * 100), 0);
/** One comparison, built from a set of sample plans for this land and these limits. */
export function compare(from: Scenario, baseCents: number, o: { id: string; title: string; fieldIds: string[]; cents: number; seasonId: string; chosen: string[]; limits: Limits; created: string; expires: string }): Scenario {
  const pick = from.options.filter((x) => x.kind === "baseline" || o.chosen.includes(x.id)).map((x) => {
    const y = scaleTo(x, o.cents, baseCents), stop = breaks(y, o.limits).find((b) => b !== "labour");
    return { ...y, feasible: !stop, blockedBy: stop, blockedNote: undefined }; // today's way is held against the limits too: a canal that closes early stops it as well
  });
  return { id: o.id, title: { en: o.title }, fieldIds: o.fieldIds, cents: o.cents, seasonId: o.seasonId, created: o.created, expires: o.expires, status: "current", limits: { cash: o.limits.cash, waterMm: o.limits.waterMm, labourDays: o.limits.labourDays }, assumptions: from.assumptions, missing: from.missing, options: pick };
}
/** The safest plan keeps the most in a bad year; between equals, the better middle wins. Plans that break a limit are out. */
export const safest = (options: ScenarioOption[]) => options.filter((x) => x.feasible).sort((a, b) => b.margin.p10 - a.margin.p10 || b.margin.p50 - a.margin.p50)[0] ?? null;
/** The plan with the best middle, whether it can be done or not. */
export const richest = (options: ScenarioOption[]) => [...options].sort((a, b) => b.margin.p50 - a.margin.p50)[0]!;
/** What one counted line is worth in rupees, so the tallest plan has at most forty lines, and where the axis begins and ends in lines. */
export function ruler(options: Pick<ScenarioOption, "margin">[]) {
  const lo = Math.min(0, ...options.map((o) => o.margin.p10 / 100)), hi = Math.max(1000, ...options.map((o) => o.margin.p90 / 100));
  const unit = [500, 1000, 2000, 5000, 10000, 20000, 50000].find((u) => (hi - lo) / u <= 40) ?? 100000;
  const down = Math.ceil(Math.abs(lo) / unit), up = Math.ceil(hi / unit);
  return { unit, down, up, lines: down + up };
}
