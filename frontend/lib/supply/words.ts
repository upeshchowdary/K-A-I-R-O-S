/**
 * The answer in plain sentences, the same for the page and for Ask KAIROS. Every figure comes from the
 * tested record; what happened in past years is said as the past, never as what will happen.
 */
import { en } from "@/lib/i18n/en";
import { SUPPLY_CROPS, supplyDistrict } from "./crops";
import { ownRush } from "./outlook";
import { formatDate } from "@/lib/format";
import type { Mandi, SupplyAnswer, SupplyData } from "./types";

const T = en.supply;
export const fill = (s: string, vals: Record<string, string | number>) => s.replace(/\{(\w+)\}/g, (_, k: string) => String(vals[k] ?? ""));
export const monthName = (m: number) => T.months[m]!;
const list = (xs: string[]) => (xs.length < 2 ? xs.join("") : `${xs.slice(0, -1).join(", ")} and ${xs.at(-1)}`);
/** "January to March", "December and January", "February" */
export function monthsText(ms: number[]): string {
  if (ms.length <= 2) return list(ms.map(monthName));
  return `${monthName(ms[0]!)} to ${monthName(ms.at(-1)!)}`;
}
const pct = (x: number) => Math.round(x * 100);
const mandiPlace = (m: Mandi) => { const d = supplyDistrict(m.district); return d && !d.toLowerCase().includes(m.name.toLowerCase()) ? `${m.name} (${d})` : m.name; };

export interface SupplyWords {
  lead: string;
  /** whose record this is, said right under the answer: one mandi's pattern is not every farmer's */
  where: string[];
  why: string[]; price: string; right: string[]; now: string[]; unknown: string[]; source: string;
}

export function supplyWords(a: SupplyAnswer, data: SupplyData): SupplyWords {
  const r = a.record, crop = SUPPLY_CROPS[a.crop].name, low = crop.toLowerCase().replace(/^bengal/, "Bengal"), month = monthName(a.month);
  const vals = { crop, low, month };
  const proven = !!(r?.tests.arrivals.pass && r.rush && r.share);
  const where: string[] = [], why: string[] = [], right: string[] = [], now: string[] = [];

  const names = r ? list(r.mandis.slice(0, 3).map(mandiPlace)) + (r.mandis.length > 3 ? fill(T.why.more, { n: r.mandis.length - 3 }) : "") : "";
  if (proven) {
    const months = monthsText(r!.rush!), held = pct(r!.rush!.reduce((s, m) => s + r!.share![m]!, 0));
    why.push(fill(T.why.rush, { names, months, held, low }));
    if (!r!.rush!.includes(a.month)) why.push(fill(T.why.month, { month, held: pct(r!.share![a.month]!) }));
    const t = r!.tests.arrivals;
    right.push(fill(T.right.arrivals, { right: t.right, years: t.years, base: pct(t.base) }));
  } else if (r && r.tests.arrivals.years >= 5) {
    const t = r.tests.arrivals;
    why.push(fill(T.why.failed, { low, right: t.right, years: t.years }));
  } else why.push(fill(r?.share ? T.why.spread : T.why.none, vals));

  if (r && r.mandis.length) {
    const only = r.mandis.length === 1;
    if (proven) {
      for (const m of a.near.slice(0, 2)) {
        const best = ownRush(m.share);
        where.push(fill(T.where.near, { mandi: m.name, month, low, held: pct(m.share[a.month]!), n: m.years.length, from: m.years[0]!, to: m.years.at(-1)!,
          best: best ? fill(T.where.best, { months: monthsText(best) }) : T.where.spread }));
      }
      if (!a.near.length) where.push(a.district ? fill(T.where.noneNear, { names, district: a.district, low }) : fill(only ? T.where.one : T.where.few, { names }));
    } else {
      why.push(fill(T.why.mandis, { names }));
      if (only) why.push(T.why.one);
      if (a.district && !a.near.length) why.push(fill(T.why.noneNear, { district: a.district, low }));
    }
    if (a.newestYear && a.newestYear < Number(data.lastFullMonth.slice(0, 4)) - 2) why.push(fill(T.why.old, { year: a.newestYear }));
  }

  if (!right.length && r?.share && r.tests.arrivals.years < 5) right.push(T.right.noMonths);
  else if (!right.length && r?.tests.arrivals.years) right.push(fill(T.right.arrivals, { right: r.tests.arrivals.right, years: r.tests.arrivals.years, base: pct(r.tests.arrivals.base) }));
  const p = r?.tests.price, months = r?.priceMonths ? monthsText(r.priceMonths) : "";
  const d = a.dips;
  const price = a.price === "usual" ? fill(T.price.usual, { months, fell: d!.fell, of: d!.of, middle: -d!.middlePct })
    : a.price === "not-proven" ? fill(T.price.notProven, { months, fell: d!.fell, of: d!.of })
      : a.price === "not-asked" ? fill(p!.pass ? T.price.elsewhere : T.price.elsewhereNot, { month, months, fell: d!.fell, of: d!.of })
        : a.price === "all-year" ? fill(T.price.allYear, vals) : T.price.none;
  if (p && p.years) right.push(fill(T.right.price, { right: p.right, years: p.years, wrong: p.years - p.right, base: pct(p.base) }), p.pass ? T.right.passed : T.right.failed);
  else if (r?.priceMonths && a.dips) right.push(T.right.silent);

  if (a.area) now.push(fill(T.now.area, { low, date: formatDate(data.signs.area.asOf, "en"), season: data.signs.area.season, sown: a.area.sown.toFixed(2), normal: a.area.normal.toFixed(2), pct: a.area.pct }));
  for (const m of a.now.slice(0, 3)) {
    const start = r!.cropYearStart - 1, span = monthsText(Array.from({ length: m.now!.months }, (_, i) => (start + i) % 12));
    now.push(fill(T.now[m.now!.side], { mandi: mandiPlace(m), span, pct: Math.abs(pct(m.now!.ratio) - 100) }));
  }
  if (a.now.slice(0, 3).some((m) => m.now!.side === "lighter")) now.push(T.now.late);
  if (a.now.slice(0, 3).some((m) => m.now!.side === "heavier")) now.push(T.now.reporting);
  if (now.length && !r?.tests.heavierLower.pass) now.push((r?.tests.heavierLower.pairs ?? 0) >= 10 ? T.now.noPrice : T.now.notTested);
  if (!now.length) now.push(fill(T.now.none, { low }));

  const unknown = [T.unknown.demand, ...(a.crop === "paddy" ? [T.unknown.paddy] : []), T.unknown.units, T.unknown.rabi];
  return { lead: fill(T.lead[a.differs ? "DIFFERS" : a.edge ? "EDGE" : a.cls], vals), where, why, price, right, now, unknown, source: fill(T.source, { date: formatDate((r?.fetchedAt ?? data.builtAt).slice(0, 10), "en") }) };
}
