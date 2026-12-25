/**
 * Climate and crop biology for the Grow engine. Pure functions: data in, numbers and reasons out.
 *
 * - Crop calendar: FAO-56 growth stages (initial, development, mid-season, late) scaled to the
 *   crop's duration, with its flowering window and the periods when stress costs most yield.
 * - Water: FAO-56 single crop coefficient (Kc) times reference evapotranspiration (ET0) from the
 *   district's 30-year normals, against effective rainfall (FAO/USDA monthly formula), for a normal
 *   year and a dry year (20th percentile rain). Paddy adds land preparation and percolation.
 * - Climate risks: heat at flowering, cold, rain at harvest, temperatures outside the crop's range.
 * - Soil test: pH range; salinity yield loss by the Maas–Hoffman threshold-slope rule (FAO-29).
 * - Forecast: the next days' rain, heat and wind against the job at hand (sowing, spraying, AWD).
 */
import type { LText } from "@/lib/demo/types";
import type { CropId, Reason, Soil } from "./types";

// ------------------------------------------------------------------ data shapes
export interface MonthNormal { m: number; tMax: number; tMin: number; rainMm: number; rainP20Mm: number; rainP80Mm: number; et0Mm: number; hotYearsPct: number }
export interface Normals {
  place: string; level: "district" | "zone"; months: MonthNormal[];
  /** the IMD observatory whose temperatures replace the grid's (rain and evaporation stay from the grid) */
  station?: { name: string; km: number | null; period: string; title: string; url: string } | null;
}
export interface Agro {
  kc: { ini: number; mid: number; end: number } | null;
  stages: { ini: number; dev: number; mid: number; late: number } | null;
  flowering: { from: number; to: number } | null;
  critical: { name: string; from: number; to: number; why: string }[];
  heatFlowerC: number | null;
  /** the heat value is a failure point (yield near zero there), not the start of damage */
  heatIsFailure?: boolean;
  coldC: number | null;
  tOpt: { min: number; max: number } | null;
  waterMm: { min: number; max: number } | null;
  rootDepthM: { min: number; max: number } | null;
  salinity: { thresholdDsM: number; slopePct: number; class: string } | null;
  ph: { min: number; max: number } | null;
  harvestRain: { sensitive: boolean; why: string } | null;
  /** FAO-33 seasonal yield response factor: relative yield loss per unit of relative water shortfall */
  ky: number | null;
}
export interface OutlookDay { date: string; tMax: number | null; tMin: number | null; rainMm: number | null; rainProb: number | null; windKmh: number | null }
export interface Outlook { place: string; days: OutlookDay[]; alerts: { title: string; level: string }[] }
export interface SoilTest { ph?: number; ecDsM?: number }

// ------------------------------------------------------------------ dates
const DAY = 86_400_000;
const ms = (iso: string) => Date.UTC(+iso.slice(0, 4), +iso.slice(5, 7) - 1, +iso.slice(8, 10));
const plus = (iso: string, n: number) => new Date(ms(iso) + n * DAY).toISOString().slice(0, 10);
const span = (a: string, b: string) => Math.round((ms(b) - ms(a)) / DAY);
const monthOf = (iso: string) => +iso.slice(5, 7);
const dim = (iso: string) => new Date(Date.UTC(+iso.slice(0, 4), +iso.slice(5, 7), 0)).getUTCDate();
const MONTH = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
export const monthName = (m: number) => MONTH[(m - 1 + 12) % 12]!;
const en = (s: string): LText => ({ en: s });
const r1 = (n: number) => Math.round(n * 10) / 10;
const r10 = (n: number) => Math.round(n / 10) * 10;

// ------------------------------------------------------------------ crop calendar
export interface Calendar {
  start: string; end: string; days: number;
  stageEnds: { ini: string; dev: string; mid: string; late: string } | null;
  flowering: { from: string; to: string } | null;
  critical: { name: string; from: string; to: string; why: string }[];
}
export function calendar(agro: Agro | null, start: string, days: number): Calendar {
  const at = (f: number) => plus(start, Math.round(f * days));
  const s = agro?.stages;
  return {
    start, end: plus(start, days), days,
    stageEnds: s ? { ini: at(s.ini), dev: at(s.ini + s.dev), mid: at(s.ini + s.dev + s.mid), late: plus(start, days) } : null,
    flowering: agro?.flowering ? { from: at(agro.flowering.from), to: at(agro.flowering.to) } : null,
    critical: (agro?.critical ?? []).map((c) => ({ name: c.name, from: at(c.from), to: at(c.to), why: c.why })),
  };
}

/** FAO-56 Kc curve: flat initial, linear rise, flat mid-season, linear fall to the end value */
export function kcAt(agro: Agro, frac: number): number {
  const k = agro.kc!, s = agro.stages!;
  const a = s.ini, b = s.ini + s.dev, c = b + s.mid;
  if (frac <= a) return k.ini;
  if (frac <= b) return k.ini + ((frac - a) / (b - a || 1)) * (k.mid - k.ini);
  if (frac <= c) return k.mid;
  return k.mid + ((Math.min(frac, 1) - c) / (1 - c || 1)) * (k.end - k.mid);
}

/** the farmer's word for where the crop is on a date */
export function stageWord(cal: Calendar, iso: string): "not-sown" | "establishing" | "growing" | "flowering" | "ripening" | "done" {
  if (iso < cal.start) return "not-sown";
  if (iso >= cal.end) return "done";
  if (cal.flowering && iso >= cal.flowering.from && iso <= cal.flowering.to) return "flowering";
  if (cal.stageEnds) {
    if (iso < cal.stageEnds.ini) return "establishing";
    if (cal.flowering ? iso < cal.flowering.from : iso < cal.stageEnds.mid) return "growing";
    return iso > (cal.flowering?.to ?? cal.stageEnds.mid) ? "ripening" : "growing";
  }
  return "growing";
}

// ------------------------------------------------------------------ water balance
/** FAO/USDA SCS simplified monthly effective rainfall (mm) */
export const effectiveRain = (p: number) => (p > 75 ? 0.8 * p - 25 : Math.max(0, 0.6 * p - 10));

/**
 * Paddy water beyond the crop's own use: saturating and puddling the field before transplanting,
 * plus percolation through the soil every day the water stands. Planning values, labelled as such.
 */
const PADDY_PREP_MM = 200;
const PERCOLATION_MM_DAY: Record<Soil, number> = { clay: 2, black: 2, loam: 4, saline: 3, "red-sandy": 6, sandy: 8 };

export interface WaterBudget {
  etcMm: number; rainMm: number; peffMm: number; needMm: number; needDryMm: number;
  monthly: { month: number; label: string; etcMm: number; rainMm: number; rainDryMm: number; peffMm: number; tMax: number; tMin: number; hotYearsPct: number; days: number }[];
  paddyExtraMm: number;
}
export function waterBudget(cropId: CropId, agro: Agro | null, start: string, days: number, normals: Normals, soil: Soil, from = start): WaterBudget | null {
  if (!agro?.kc || !agro.stages) return null;
  const isPaddy = cropId === "paddy";
  const byMonth = new Map<string, WaterBudget["monthly"][number]>();
  let etc = 0, peff = 0, peffDry = 0, rain = 0;
  for (let i = Math.max(0, span(start, from)); i < days; i++) {
    const d = plus(start, i);
    const n = normals.months[monthOf(d) - 1]!;
    const k = kcAt(agro, (i + 0.5) / days);
    const len = dim(d);
    const e = (k * n.et0Mm) / len;
    const pe = effectiveRain(n.rainMm) / len, ped = effectiveRain(n.rainP20Mm) / len;
    etc += e; peff += pe; peffDry += ped; rain += n.rainMm / len;
    const key = d.slice(0, 7);
    const row = byMonth.get(key) ?? { month: n.m, label: monthName(n.m), etcMm: 0, rainMm: 0, rainDryMm: 0, peffMm: 0, tMax: n.tMax, tMin: n.tMin, hotYearsPct: n.hotYearsPct, days: 0 };
    row.etcMm += e; row.rainMm += n.rainMm / len; row.rainDryMm += n.rainP20Mm / len; row.peffMm += pe; row.days += 1;
    byMonth.set(key, row);
  }
  const counted = Math.max(0, days - Math.max(0, span(start, from)));
  const paddyExtra = isPaddy ? (from <= start ? PADDY_PREP_MM : 0) + PERCOLATION_MM_DAY[soil] * counted : 0;
  return {
    etcMm: r10(etc), rainMm: r10(rain), peffMm: r10(peff),
    needMm: r10(Math.max(0, etc + paddyExtra - peff)), needDryMm: r10(Math.max(0, etc + paddyExtra - peffDry)),
    monthly: [...byMonth.values()].map((m) => ({ ...m, etcMm: r1(m.etcMm), rainMm: r1(m.rainMm), rainDryMm: r1(m.rainDryMm), peffMm: r1(m.peffMm) })),
    paddyExtraMm: r10(paddyExtra),
  };
}

// ------------------------------------------------------------------ climate risks
const weighted = (normals: Normals, from: string, to: string, pick: (n: MonthNormal) => number) => {
  let sum = 0, n = 0;
  for (let d = from; d <= to; d = plus(d, 1)) { sum += pick(normals.months[monthOf(d) - 1]!); n++; }
  return n ? sum / n : NaN;
};
const monthsSpan = (from: string, to: string) => {
  const a = monthName(monthOf(from)), b = monthName(monthOf(to));
  return a === b ? a : `${a}–${b}`;
};

export interface ClimateRead { reasons: Reason[]; heatAtFlower: number | null; harvestRainMm: number | null }
export function climateRisks(name: string, agro: Agro | null, cal: Calendar, normals: Normals): ClimateRead {
  const reasons: Reason[] = [];
  let heatAtFlower: number | null = null, harvestRainMm: number | null = null;
  if (!agro) return { reasons, heatAtFlower, harvestRainMm };
  // the flowering window, or where none is sourced, FAO's most sensitive period (flowering and pod or grain set)
  const fw = cal.flowering ?? (cal.critical[0] ? { from: cal.critical[0].from, to: cal.critical[0].to } : null);
  if (fw) {
    const tx = weighted(normals, fw.from, fw.to, (m) => m.tMax);
    const hot = weighted(normals, fw.from, fw.to, (m) => m.hotYearsPct);
    heatAtFlower = r1(tx);
    const when = monthsSpan(fw.from, fw.to);
    if (agro.heatFlowerC != null) {
      // grid estimates (~50 km; coast reads cool, inland March warm) need a wide margin before a hard stop;
      // an IMD station's own normals need less
      // a failure point (cotton: 40/32 °C, zero bolls) is itself the stop, and damage starts about 4 °C below it
      const margin = agro.heatIsFailure ? (normals.station ? 0 : 2) : normals.station ? 3 : 5;
      const warnAt = agro.heatIsFailure ? agro.heatFlowerC - 4 : agro.heatFlowerC;
      if (tx >= agro.heatFlowerC + margin) reasons.push({ tone: "stop", text: en(`${name} would flower in ${when}, when days here normally reach ${r1(tx)}°C, well above the ${agro.heatFlowerC}°C it can take at flowering. Seed set would fail.`) });
      else if (tx >= warnAt) reasons.push({ tone: "minus", text: en(agro.heatIsFailure
        ? `Flowering falls in ${when}: normal highs of ${r1(tx)}°C are close to the ${agro.heatFlowerC}°C at which it sets no fruit; expect flower and boll shedding. Time sowing so flowering misses the hottest weeks.`
        : `Flowering falls in ${when}: normal highs of ${r1(tx)}°C are at or above its ${agro.heatFlowerC}°C limit. Time sowing so flowering misses the hottest weeks.`) });
      else if (hot >= 30 && tx >= warnAt - 3) reasons.push({ tone: "minus", text: en(`Flowering in ${when} is usually fine (${r1(tx)}°C highs), but about ${Math.round(hot / 10)} years in 10 turn very hot then.`) });
      else reasons.push({ tone: "plus", text: en(`Flowers in ${when}, when normal highs (${r1(tx)}°C) stay below its ${agro.heatFlowerC}°C limit.`) });
    }
    if (agro.coldC != null) {
      const tn = weighted(normals, fw.from, fw.to, (m) => m.tMin);
      if (tn < agro.coldC) reasons.push({ tone: "minus", text: en(`Nights at flowering average ${r1(tn)}°C, below the ${agro.coldC}°C it needs; expect poor seed set.`) });
    }
  }
  if (agro.harvestRain?.sensitive) {
    const last = plus(cal.end, -14);
    const rain = weighted(normals, last, cal.end, (m) => m.rainMm);
    harvestRainMm = Math.round(rain);
    if (rain >= 100) reasons.push({ tone: "minus", text: en(`Harvest falls in ${monthsSpan(last, cal.end)}, a month that normally brings ${Math.round(rain)} mm of rain. ${agro.harvestRain.why}`) });
  }
  if (agro.tOpt) {
    const mean = weighted(normals, cal.start, plus(cal.end, -1), (m) => (m.tMax + m.tMin) / 2);
    if (mean > agro.tOpt.max + 2) reasons.push({ tone: "minus", text: en(`The season averages ${r1(mean)}°C here, warmer than its best range (${agro.tOpt.min}–${agro.tOpt.max}°C).`) });
    else if (mean < agro.tOpt.min - 2) reasons.push({ tone: "minus", text: en(`The season averages ${r1(mean)}°C here, cooler than its best range (${agro.tOpt.min}–${agro.tOpt.max}°C).`) });
  }
  return { reasons, heatAtFlower, harvestRainMm };
}

// ------------------------------------------------------------------ soil test
export function soilTestRisks(name: string, agro: Agro | null, test: SoilTest | undefined): Reason[] {
  const out: Reason[] = [];
  if (!agro || !test) return out;
  if (test.ph != null && agro.ph) {
    if (test.ph > agro.ph.max + 0.5) out.push({ tone: "minus", text: en(`Your soil pH is ${test.ph}, above the ${agro.ph.min}–${agro.ph.max} ${name.toLowerCase()} prefers: zinc and iron get locked up. Ask your KVK about gypsum and zinc.`) });
    else if (test.ph < agro.ph.min - 0.5) out.push({ tone: "minus", text: en(`Your soil pH is ${test.ph}, below the ${agro.ph.min}–${agro.ph.max} ${name.toLowerCase()} prefers. Liming may be needed.`) });
    else out.push({ tone: "plus", text: en(`Your soil pH (${test.ph}) suits it.`) });
  }
  if (test.ecDsM != null && agro.salinity) {
    const loss = Math.max(0, agro.salinity.slopePct * (test.ecDsM - agro.salinity.thresholdDsM));
    if (loss >= 50) out.push({ tone: "stop", text: en(`Your soil salinity (${test.ecDsM} dS/m) would cut its yield by about ${Math.min(100, Math.round(loss))}%: it is ${agro.salinity.class.replace("-", " ")} to salt.`) });
    else if (loss >= 10) out.push({ tone: "minus", text: en(`Your soil salinity (${test.ecDsM} dS/m) would cut its yield by about ${Math.round(loss)}%.`) });
  }
  return out;
}

// ------------------------------------------------------------------ forecast against the job
export type Job = "sow" | "spray" | "awd" | "stock-animals" | "other";
export function outlookRisks(job: Job, o: Outlook | undefined, today: string): Reason[] {
  const out: Reason[] = [];
  if (!o?.days.length) return out;
  const next = (n: number) => o.days.filter((d) => d.date >= today && d.date < plus(today, n));
  const rain3 = next(3).reduce((s, d) => s + (d.rainMm ?? 0), 0);
  const wettest = next(3).reduce<OutlookDay | null>((a, d) => (!a || (d.rainMm ?? 0) > (a.rainMm ?? 0) ? d : a), null);
  const hot = next(5).filter((d) => (d.tMax ?? 0) >= 40);
  for (const a of o.alerts.slice(0, 1)) out.push({ tone: "minus", text: en(`Official alert for your area: ${a.title}. Wait until it passes.`) });
  if (job === "sow") {
    if (rain3 >= 50) out.push({ tone: "minus", text: en(`About ${Math.round(rain3)} mm of rain is forecast in the next 3 days (most on ${wettest?.date.slice(5)}): sow after it, or seed may rot and wash out.`) });
    if (hot.length) out.push({ tone: "minus", text: en(`Days of ${Math.round(Math.max(...hot.map((d) => d.tMax ?? 0)))}°C are forecast: seedlings need water the first week.`) });
  }
  if (job === "spray" || job === "stock-animals") {
    const bad = next(2).find((d) => (d.rainMm ?? 0) >= 5 || (d.windKmh ?? 0) >= 15);
    if (job === "spray" && bad) out.push({ tone: "minus", text: en(`${(bad.rainMm ?? 0) >= 5 ? `Rain (${Math.round(bad.rainMm ?? 0)} mm)` : `Wind of ${Math.round(bad.windKmh ?? 0)} km/h`} is forecast on ${bad.date.slice(5)}: spray on a calm, dry day so it does not wash off or drift.`) });
    if (job === "stock-animals" && rain3 >= 80) out.push({ tone: "minus", text: en(`Heavy rain (${Math.round(rain3)} mm in 3 days) is forecast: check bunds and outlet screens first so fish are not washed out.`) });
  }
  if (job === "awd" && rain3 >= 20) out.push({ tone: "plus", text: en(`About ${Math.round(rain3)} mm of rain is forecast in 3 days: skip the next irrigation.`) });
  return out;
}
