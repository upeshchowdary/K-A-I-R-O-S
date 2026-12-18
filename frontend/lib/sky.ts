/**
 * The sky behind Today's live weather, computed, not chosen: the sun's elevation over the reading's point at
 * the reading's time (NOAA's simplified solar position, about 0.5° accuracy) sets the colour of the sky,
 * and rain now (or very likely within the hour) greys it. Pure functions so they can be tested.
 */

const rad = Math.PI / 180;

/** Solar elevation in degrees for a UTC instant at latitude/longitude (degrees, east positive). */
export function solarElevation(at: Date, lat: number, lon: number): number {
  const start = Date.UTC(at.getUTCFullYear(), 0, 1);
  const dayOfYear = Math.floor((at.getTime() - start) / 864e5) + 1;
  const hours = at.getUTCHours() + at.getUTCMinutes() / 60 + at.getUTCSeconds() / 3600;
  const g = ((2 * Math.PI) / 365) * (dayOfYear - 1 + (hours - 12) / 24); // fractional year, radians
  const eqTime = 229.18 * (0.000075 + 0.001868 * Math.cos(g) - 0.032077 * Math.sin(g) - 0.014615 * Math.cos(2 * g) - 0.040849 * Math.sin(2 * g));
  const decl = 0.006918 - 0.399912 * Math.cos(g) + 0.070257 * Math.sin(g) - 0.006758 * Math.cos(2 * g) + 0.000907 * Math.sin(2 * g) - 0.002697 * Math.cos(3 * g) + 0.00148 * Math.sin(3 * g);
  const trueSolarMin = hours * 60 + eqTime + 4 * lon;
  const hourAngle = (trueSolarMin / 4 - 180) * rad;
  const cosZenith = Math.sin(lat * rad) * Math.sin(decl) + Math.cos(lat * rad) * Math.cos(decl) * Math.cos(hourAngle);
  return 90 - Math.acos(Math.max(-1, Math.min(1, cosZenith))) / rad;
}

export type RGB = [number, number, number];
const hex = (h: string): RGB => [parseInt(h.slice(1, 3), 16), parseInt(h.slice(3, 5), 16), parseInt(h.slice(5, 7), 16)];
const mix = (a: RGB, b: RGB, t: number): RGB => [0, 1, 2].map((i) => Math.round(a[i]! + (b[i]! - a[i]!) * t)) as RGB;
const css = (c: RGB) => `rgb(${c[0]} ${c[1]} ${c[2]})`;

/** sky at the zenith and at the horizon by sun elevation: night, astronomical to civil twilight, golden hour, day */
// deep enough everywhere for white text at AA (checked in tests/unit/sky.test.ts)
export const KEYS: Array<{ e: number; top: RGB; bottom: RGB }> = [
  { e: -18, top: hex("#070f1d"), bottom: hex("#12233d") },
  { e: -8, top: hex("#0e1d38"), bottom: hex("#263559") },
  { e: -3, top: hex("#1c2d5a"), bottom: hex("#7a4560") },
  { e: 2, top: hex("#2d4f86"), bottom: hex("#9a5634") },
  { e: 10, top: hex("#1b5a9e"), bottom: hex("#3a72ad") },
  { e: 40, top: hex("#17549a"), bottom: hex("#336ea9") },
];
export const RAIN = { day: [hex("#36424d"), hex("#56616c")], night: [hex("#11161d"), hex("#27303a")] } as const;

export interface Sky { top: string; bottom: string; night: boolean; elevation: number; rain: number }

/** `rain` 0–1: how much the rain greys the sky (0 dry, 1 raining now). */
export function skyFor(elevation: number, rain: number): Sky {
  const e = Math.max(KEYS[0]!.e, Math.min(KEYS.at(-1)!.e, elevation));
  let i = 0;
  while (i < KEYS.length - 2 && e > KEYS[i + 1]!.e) i++;
  const a = KEYS[i]!, b = KEYS[i + 1]!;
  const t = (e - a.e) / (b.e - a.e);
  let top = mix(a.top, b.top, t), bottom = mix(a.bottom, b.bottom, t);
  const night = elevation < -4;
  const r = Math.max(0, Math.min(1, rain)) * 0.85;
  const [rt, rb] = night ? RAIN.night : RAIN.day;
  top = mix(top, rt, r);
  bottom = mix(bottom, rb, r);
  return { top: css(top), bottom: css(bottom), night, elevation, rain: Math.max(0, Math.min(1, rain)) };
}

/**
 * Sunrise and sunset (sun's centre crossing -0.833°, the usual refraction allowance) on the calendar day of `at`
 * in India Standard Time, found by stepping the same solar model every two minutes. Null at the poles' extremes.
 */
export function sunTimes(at: Date, lat: number, lon: number): { rise: Date; set: Date } | null {
  const IST = 5.5 * 36e5;
  const midnight = Math.floor((at.getTime() + IST) / 864e5) * 864e5 - IST;
  let rise: Date | null = null, set: Date | null = null;
  let prev = solarElevation(new Date(midnight), lat, lon);
  for (let t = midnight + 12e4; t <= midnight + 864e5; t += 12e4) {
    const e = solarElevation(new Date(t), lat, lon);
    if (!rise && prev < -0.833 && e >= -0.833) rise = new Date(t);
    if (rise && prev >= -0.833 && e < -0.833) { set = new Date(t); break; }
    prev = e;
  }
  return rise && set ? { rise, set } : null;
}
