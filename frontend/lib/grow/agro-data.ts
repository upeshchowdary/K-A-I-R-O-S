/**
 * Loads the two sourced data files behind the climate checks:
 * - data/grow/crop-agro.json: crop biology (FAO-56 Kc and stages, flowering, heat and cold limits,
 *   water need, salinity, pH, rain at harvest), every value with its source id;
 * - data/grow/climate-normals.json: 1991–2020 monthly normals for the 26 district headquarters,
 *   built by scripts/grow-climate.mjs;
 * - data/grow/station-normals.json: IMD observatory temperature normals, which replace the grid's
 *   temperatures for the districts with a representative station (the grid reads the coast cool).
 * Values without a source arrive as null and the checks that need them are skipped, never guessed.
 */
import agroRaw from "@/data/grow/crop-agro.json";
import normalsRaw from "@/data/grow/climate-normals.json";
import stationRaw from "@/data/grow/station-normals.json";
import { DISTRICT_ZONE, ZONES } from "./zones";
import type { Agro, MonthNormal, Normals } from "./climate";
import type { CropId, Zone } from "./types";

type V<T> = ({ src?: string } & T) | null | undefined;
interface RawCrop {
  kc?: V<{ ini: number; mid: number; end: number }>;
  stages?: V<{ ini: number; dev: number; mid: number; late: number }>;
  flowering?: V<{ from: number; to: number }>;
  critical?: { name: string; from: number; to: number; why: string; src?: string }[] | null;
  heatFlowerC?: V<{ value: number | null; kind?: "failure" }>;
  coldC?: V<{ value: number | null }>;
  tOpt?: V<{ min: number; max: number }>;
  waterMm?: V<{ min: number; max: number }>;
  rootDepthM?: V<{ min: number; max: number }>;
  salinity?: V<{ thresholdDsM: number; slopePct: number; class: string }>;
  ph?: V<{ min: number; max: number }>;
  harvestRain?: V<{ sensitive: boolean; why: string }>;
  ky?: V<{ season: number | null }>;
}
const raw = agroRaw as unknown as { sources: Record<string, { title: string; url: string; year?: number }>; crops: Record<string, RawCrop> };

const num = (x: unknown): x is number => typeof x === "number" && Number.isFinite(x);
const strip = <T extends object>(v: V<T>, keys: (keyof T)[]): T | null => {
  if (!v) return null;
  for (const k of keys) if (!num(v[k]) && typeof v[k] !== "boolean" && typeof v[k] !== "string") return null;
  const out = {} as T;
  for (const k of keys) out[k] = v[k] as T[keyof T];
  return out;
};

function toAgro(c: RawCrop | undefined): Agro | null {
  if (!c) return null;
  const stages = strip(c.stages, ["ini", "dev", "mid", "late"]);
  const sum = stages ? stages.ini + stages.dev + stages.mid + stages.late : 0;
  return {
    kc: strip(c.kc, ["ini", "mid", "end"]),
    stages: stages && Math.abs(sum - 1) < 0.05 ? stages : null,
    flowering: strip(c.flowering, ["from", "to"]),
    critical: (c.critical ?? []).filter((x) => num(x.from) && num(x.to)).map(({ name, from, to, why }) => ({ name, from, to, why })),
    heatFlowerC: num(c.heatFlowerC?.value) ? c.heatFlowerC!.value : null,
    heatIsFailure: c.heatFlowerC?.kind === "failure",
    coldC: num(c.coldC?.value) ? c.coldC!.value : null,
    tOpt: strip(c.tOpt, ["min", "max"]),
    waterMm: strip(c.waterMm, ["min", "max"]),
    rootDepthM: strip(c.rootDepthM, ["min", "max"]),
    salinity: strip(c.salinity, ["thresholdDsM", "slopePct", "class"]),
    ph: strip(c.ph, ["min", "max"]),
    harvestRain: strip(c.harvestRain, ["sensitive", "why"]),
    ky: num(c.ky?.season) ? c.ky!.season : null,
  };
}

const AGRO = new Map<string, Agro | null>(Object.keys(raw.crops ?? {}).map((k) => [k, toAgro(raw.crops[k])]));
export const agroOf = (id: CropId): Agro | null => AGRO.get(id) ?? null;
export const AGRO_SOURCES = raw.sources ?? {};

// ------------------------------------------------------------------ climate normals
const nr = normalsRaw as unknown as { period: string; source: { title: string; url: string; note?: string }; districts: Record<string, { lat: number; lon: number; months: MonthNormal[] }> };
const valid = (ms: MonthNormal[] | undefined) => Array.isArray(ms) && ms.length === 12 && ms.every((m) => num(m.tMax) && num(m.tMin) && num(m.rainMm) && num(m.et0Mm));

// IMD station temperatures over the grid's, where a station represents the district
const sr = stationRaw as unknown as {
  sources: Record<string, { title: string; url: string; year?: number | null }>;
  stations: Record<string, { period: string; tMax: number[]; tMin: number[]; src: string }>;
  districts: Record<string, { station: string | null; km?: number }>;
};
const twelve = (a: unknown): a is number[] => Array.isArray(a) && a.length === 12 && a.every(num);
const STATION_OF = new Map<string, NonNullable<Normals["station"]>>();
const MONTHS = new Map<string, MonthNormal[]>();
for (const [d, v] of Object.entries(nr.districts ?? {})) {
  if (!valid(v.months)) continue;
  const link = sr.districts?.[d];
  const st = link?.station ? sr.stations?.[link.station] : undefined;
  if (st && twelve(st.tMax) && twelve(st.tMin) && st.tMax.every((x, i) => x > st.tMin[i]!)) {
    const source = sr.sources?.[st.src];
    STATION_OF.set(d, { name: link!.station!, km: link!.km ?? null, period: st.period, title: source?.title ?? "IMD", url: source?.url ?? "" });
    MONTHS.set(d, v.months.map((m, i) => ({ ...m, tMax: st.tMax[i]!, tMin: st.tMin[i]! })));
  } else MONTHS.set(d, v.months);
}

const ZONE_NORMALS = new Map<Zone, Normals>();
for (const zone of new Set(Object.values(DISTRICT_ZONE))) {
  const ds = [...MONTHS.entries()].filter(([d]) => DISTRICT_ZONE[d] === zone).map(([d, months]) => [d, { months }] as const);
  if (!ds.length) continue;
  const avg = (i: number, k: keyof MonthNormal) => ds.reduce((s, [, v]) => s + (v.months[i]![k] as number ?? 0), 0) / ds.length;
  ZONE_NORMALS.set(zone, {
    place: `the ${ZONES[zone].name.en} zone (average of ${ds.length} district${ds.length > 1 ? "s" : ""})`, level: "zone",
    months: Array.from({ length: 12 }, (_, i) => ({
      m: i + 1, tMax: avg(i, "tMax"), tMin: avg(i, "tMin"), rainMm: avg(i, "rainMm"), rainP20Mm: avg(i, "rainP20Mm"),
      rainP80Mm: avg(i, "rainP80Mm"), et0Mm: avg(i, "et0Mm"), hotYearsPct: avg(i, "hotYearsPct"),
    })),
  });
}

/** the district's own normals, else the zone average, else null */
export function normalsFor(district: string | undefined, zone: Zone): Normals | null {
  const months = district ? MONTHS.get(district) : undefined;
  if (months) return { place: district!, level: "district", months, station: STATION_OF.get(district!) ?? null };
  return ZONE_NORMALS.get(zone) ?? null;
}
export const districtPoint = (district: string | undefined) => (district && nr.districts?.[district] ? { lat: nr.districts[district]!.lat, lon: nr.districts[district]!.lon } : null);
export const CLIMATE_SOURCE = { period: nr.period, ...nr.source };
