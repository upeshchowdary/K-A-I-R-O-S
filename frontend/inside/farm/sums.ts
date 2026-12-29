/** The sums and rules of the farm pages with no screen in them, so each can be tested on its own. */
import { SPRAY_LIMITS } from "@/lib/maps/agro";

// ---- jobs
/** Spraying, fertiliser, cutting and drying are lost to rain; most other jobs are not. */
export const needsDry = (title: string) => /\b(spray|fertili[sz]er|urea|dap|potash|cut|harvest|thresh|dry the|drying)\w*/i.test(title) && !/\b(book|check|test|re-?check|write|before)\b/i.test(title);
/** Jobs under the day they stand on: what is late first, then day by day. */
export function byDay<J extends { when: number }>(jobs: J[], today: string, dayOf: (t: number) => string): { day: string; late: boolean; jobs: J[] }[] {
  const late = jobs.filter((j) => dayOf(j.when) < today), out = new Map<string, J[]>();
  for (const j of jobs) { const d = dayOf(j.when); if (d >= today) out.set(d, [...(out.get(d) ?? []), j]); }
  return [...(late.length ? [{ day: today, late: true, jobs: late }] : []), ...[...out].sort(([a], [b]) => a.localeCompare(b)).map(([day, list]) => ({ day, late: false, jobs: list }))];
}

// ---- hours: what each one is good for
export type Work = "spray" | "cut" | "dry";
export type Why = "good" | "rain" | "wind" | "still" | "hot" | "dark" | "damp" | "cloud" | "unknown";
export interface Hour { t: number; hour: number; temp: number | null; rain: number | null; mm: number | null; wind: number | null; cloud: number | null }
/** Hours past the end of the forecast, or with no rain figure, are not dry hours. */
const told = (hours: Hour[], i: number, after: number) => i + after < hours.length && hours.slice(i, i + after + 1).every((h) => h.mm !== null || h.rain !== null);
const wetSoon = (hours: Hour[], i: number, after: number) => hours.slice(i, i + after + 1).some((h) => (h.mm ?? 0) > 0 || (h.rain ?? 0) >= SPRAY_LIMITS.maxRainProbPct);
/**
 * One hour, one job. Spraying keeps the site's own limits (daylight, wind 3 to 15 km/h, not above 35 degrees, three dry hours after).
 * Cutting wants daylight, no rain in this hour or the next three and none in the six before it, and the dew gone (from nine in the morning).
 * Drying grain in the sun wants the strong hours of the day, no rain near, and a sky that is not closed.
 */
export function hourFor(work: Work, hours: Hour[], i: number): Why {
  const h = hours[i]!, L = SPRAY_LIMITS;
  if (h.mm === null && h.rain === null) return "unknown";
  if (work === "spray") {
    if (h.hour < L.firstHour || h.hour >= L.lastHour) return "dark";
    if (h.wind === null || h.temp === null) return "unknown";
    if (wetSoon(hours, i, L.dryHoursAfter)) return "rain";
    if (!told(hours, i, L.dryHoursAfter)) return "unknown";
    return h.wind > L.maxWindKmh ? "wind" : h.wind < L.minWindKmh ? "still" : h.temp > L.maxTempC ? "hot" : "good";
  }
  if (work === "cut") {
    if (h.hour < 6 || h.hour >= 18) return "dark";
    if (wetSoon(hours, i, 3)) return "rain";
    if (!told(hours, i, 3)) return "unknown";
    if (h.hour < 9 || hours.slice(Math.max(0, i - 6), i).some((x) => (x.mm ?? 0) > 0)) return "damp";
    return "good";
  }
  if (h.hour < 9 || h.hour >= 17) return "dark";
  if (wetSoon(hours, i, 2)) return "rain";
  if (!told(hours, i, 2)) return "unknown";
  return (h.cloud ?? 0) > 75 ? "cloud" : "good";
}
/** Runs of good hours, as places in the list: from, and the first hour after. */
export function runs(ok: boolean[]): { from: number; to: number }[] {
  const out: { from: number; to: number }[] = [];
  ok.forEach((x, i) => { if (!x) return; const r = out.at(-1); if (r && r.to === i) r.to = i + 1; else out.push({ from: i, to: i + 1 }); });
  return out;
}
/** The longest dry spell ahead, in days, and where it starts. A day counts as dry under half a millimetre. */
export function drySpell(days: { mm: number }[]): { from: number; days: number } {
  let best = { from: 0, days: 0 }, from = 0;
  days.forEach((d, i) => { if (d.mm >= 0.5) { from = i + 1; return; } if (i - from + 1 > best.days) best = { from, days: i - from + 1 }; });
  return best;
}
/** Do two forecasts say the same? Three degrees or a wet day against a dry one is a real difference. */
export const agree = (m: { ecmwfMax: number | null; gfsMax: number | null; ecmwfRain: number | null; gfsRain: number | null }): "yes" | "heat" | "rain" | "unknown" => {
  if (m.ecmwfRain === null || m.gfsRain === null) return "unknown";
  if ((m.ecmwfRain >= 2.5) !== (m.gfsRain >= 2.5) && Math.abs(m.ecmwfRain - m.gfsRain) >= 2.5) return "rain";
  return m.ecmwfMax !== null && m.gfsMax !== null && Math.abs(m.ecmwfMax - m.gfsMax) >= 3 ? "heat" : "yes";
};

// ---- a field's growth
/** Days in the main field of the paddies grown here: seed to seed (data/grow/varieties.json) less 25 in the nursery. By name and by the name farmers use. */
const LONG: Record<string, number> = {
  mtu1010: 95, cottondorasannalu: 95, bpt5204: 125, sambamahsuri: 125, mtu7029: 125, swarna: 125, mtu1061: 125, indra: 125, mtu1064: 125, amara: 125, mtu1121: 100, sridruthi: 100, sridhruti: 100, mtu1156: 95, tarangini: 95, mtu1153: 95, chandra: 95,
  mtu1075: 110, pushyami: 110, mtu1224: 115, maruterusamba: 115, mtu1262: 130, maruterumahsuri: 130, bpt3291: 112, sonamahsuri: 112, bpt2270: 137, bhavapurisannalu: 137, nlr34449: 97, nelloremahsuri: 97, nlr3354: 97, nelloredhanyarasi: 97, nlr40024: 97, swetha: 97, nlr3041: 112, nelloresona: 112, nlr4001: 117, nelloresiri: 117, mcm100: 115, panduranga: 115,
};
/** "MTU-1010", "mtu1010 certified" and "MTU 1010" are one variety; 110 days where the name is not known. */
export const longOf = (variety: string | null | undefined) => { const v = (variety ?? "").toLowerCase().replace(/[^a-z0-9]/g, ""), k = v && Object.keys(LONG).find((x) => v.startsWith(x)); return k ? LONG[k]! : 110; };
/** How far along a paddy crop is from its age in the field. */
export const stageAt = (day: number | null, long: number) => { if (day === null) return "tillering" as const; const x = day / long; return x < 0.45 ? ("tillering" as const) : x < 0.62 ? ("panicle" as const) : x < 0.75 ? ("flowering" as const) : x < 0.93 ? ("grain-fill" as const) : ("mature" as const); };
/** The stage of a crop on a day. Only paddy's is worked out; of any other crop these pages say that it grows. */
export const stageOn = (crop: string | null | undefined, variety: string | null | undefined, planted: string | null | undefined, today: string) => (!crop ? ("fallow" as const) : /^(paddy|rice)\b/i.test(crop.trim()) ? stageAt(planted ? Math.round((Date.parse(today) - Date.parse(planted)) / 864e5) : null, longOf(variety)) : ("tillering" as const));
/** A day as a form gives it, inside what makes sense: a year typed wrong (0026, 20261) is not a day. */
export const goodDay = (day: string, from: string, to: string) => /^\d{4}-\d{2}-\d{2}$/.test(day) && day >= from && day <= to;
/** Acres and cents as typed, to acres with two decimals. */
export const acresFrom = (acre: string, cent: string) => Math.round(Number(acre || 0) * 100 + Number(cent || 0)) / 100;
