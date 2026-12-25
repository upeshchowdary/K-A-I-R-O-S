/** Pure farm maths shared by the map routes and panels. */
import districts from "./ap-districts.json";

/** USDA soil texture triangle (percent sand, silt, clay). */
export function usdaTexture(sand: number | null, silt: number | null, clay: number | null): string | null {
  if (sand === null || silt === null || clay === null) return null;
  if (silt + 1.5 * clay < 15) return "Sand";
  if (silt + 2 * clay < 30) return "Loamy Sand";
  if (clay >= 40 && silt >= 40) return "Silty Clay";
  if (clay >= 35 && sand > 45) return "Sandy Clay";
  if (clay >= 40) return "Clay";
  if (clay >= 27) return sand > 45 ? "Sandy Clay Loam" : sand > 20 ? "Clay Loam" : "Silty Clay Loam";
  if (clay >= 20 && sand > 45 && silt < 28) return "Sandy Clay Loam";
  if (silt >= 80 && clay < 12) return "Silt";
  if (silt >= 50) return "Silt Loam";
  if (clay >= 7 && silt >= 28 && sand <= 52) return "Loam";
  return "Sandy Loam";
}

/** Andhra Pradesh land measure: 100 cents = 1 acre. */
export function acresAndCents(acres: number): { acres: number; cents: number } {
  const total = Math.round(acres * 100);
  return { acres: Math.floor(total / 100), cents: total % 100 };
}

/** A reading older than this is history, not "now". */
export function isStale(iso: string | null, now = Date.now(), maxHours = 24): boolean {
  if (!iso) return true;
  const t = Date.parse(iso);
  return !Number.isFinite(t) || now - t > maxHours * 3600_000;
}

/** Sum that stays unknown when nothing was reported (never a made-up 0). */
export function sumKnown(values: (number | null | undefined)[]): number | null {
  const known = values.filter((v): v is number => typeof v === "number");
  return known.length ? Math.round(known.reduce((a, b) => a + b, 0) * 10) / 10 : null;
}

export interface SprayHour {
  time: string; // local ISO, e.g. 2026-12-14T06:00
  windKmh: number | null;
  rainMm: number | null;
  rainProbPct: number | null;
  tempC: number | null;
}

export const SPRAY_LIMITS = { minWindKmh: 3, maxWindKmh: 15, maxTempC: 35, maxRainProbPct: 30, dryHoursAfter: 3, firstHour: 6, lastHour: 18 };

/** Per hour: daylight, calm, not too hot, and dry for the hours after (the spray rule of thumb). */
export function sprayOkHours(hours: SprayHour[], nowLocal: string): boolean[] {
  const L = SPRAY_LIMITS;
  const dry = (h: SprayHour | undefined) => !!h && h.rainMm === 0 && h.rainProbPct !== null && h.rainProbPct < L.maxRainProbPct;
  return hours.map((h, i) => {
    const hr = Number(h.time.slice(11, 13));
    if (h.time < nowLocal.slice(0, 13) || hr < L.firstHour || hr >= L.lastHour) return false;
    if (h.windKmh === null || h.windKmh < L.minWindKmh || h.windKmh > L.maxWindKmh || h.tempC === null || h.tempC > L.maxTempC) return false;
    for (let k = 0; k <= L.dryHoursAfter; k++) if (!dry(hours[i + k])) return false;
    return true;
  });
}

/** First run of 2+ daylight hours that are calm, not too hot and dry for the following hours. */
export function findSprayWindow(hours: SprayHour[], nowLocal: string): { start: string; end: string } | null {
  const ok = sprayOkHours(hours, nowLocal);
  for (let i = 0; i < hours.length - 1; i++) {
    if (!ok[i] || !ok[i + 1]) continue;
    let j = i + 1;
    while (ok[j + 1] && hours[j + 1]!.time.slice(0, 10) === hours[i]!.time.slice(0, 10)) j++;
    const endHour = String(Number(hours[j]!.time.slice(11, 13)) + 1).padStart(2, "0");
    return { start: hours[i]!.time, end: `${hours[j]!.time.slice(0, 11)}${endHour}:00` };
  }
  return null;
}

type Ring = number[][];
const inRing = (x: number, y: number, ring: Ring) => {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [xi = 0, yi = 0] = ring[i]!;
    const [xj = 0, yj = 0] = ring[j]!;
    if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
};

export const AP_DISTRICT_GEOJSON = districts;

/** District name from the real outline, or null outside Andhra Pradesh. */
export function districtNameAt(lon: number, lat: number): string | null {
  for (const f of districts.features) {
    const g = f.geometry as { type: string; coordinates: unknown };
    const polys = (g.type === "Polygon" ? [g.coordinates] : g.coordinates) as Ring[][];
    if (polys.some((p) => inRing(lon, lat, p[0]!) && !p.slice(1).some((hole) => inRing(lon, lat, hole)))) return f.properties.name;
  }
  return null;
}

/** A satellite reading of a field counts only when most of the field was visible. */
export const MIN_CLEAR_PCT = 60;
/** Holdings here are small; a bigger outline is usually a drawing made while zoomed out. */
export const LARGE_FIELD_ACRES = 50;
