/**
 * The light on the farm at one moment: where the sun really is, how much cloud and rain there is, and from those the colours of the sky.
 * The sky is composed for reading. By day it is pale morning haze (dark words, 8:1 or better); after dusk it is deep blue (white words, 7:1 or better).
 */
import { solarElevation } from "@/lib/sky"; import { moonAt, type Moon } from "./moon";

export type RGB = readonly [number, number, number];
export interface Light { elevation: number; azimuth: number; cloud: number; rain: number; wind: number; dark: boolean; top: RGB; mid: RGB; low: RGB; sun: RGB; power: number; glow: number; /** the body that lights the field: where it stands and what it is */ from: { azimuth: number; elevation: number }; body: "sun" | "moon" | "none"; moon: Moon; /** 0-1: how bright the moonlight is */ moonlight: number }
const R = Math.PI / 180; const clamp = (x: number, a = 0, b = 1) => Math.min(b, Math.max(a, x)); const step = (a: number, b: number, x: number) => { const t = clamp((x - a) / (b - a)); return t * t * (3 - 2 * t); };
const hex = (h: string): RGB => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16) / 255) as unknown as RGB; const mix = (a: RGB, b: RGB, t: number): RGB => [0, 1, 2].map((i) => a[i]! + (b[i]! - a[i]!) * t) as unknown as RGB;

/** Degrees right of due south (east is negative), from the change of elevation: no second solar model to keep in step. */
export function solarAzimuth(at: Date, lat: number, lon: number): number {
  const e = solarElevation(at, lat, lon) * R; const n = Math.floor((at.getTime() - Date.UTC(at.getUTCFullYear(), 0, 1)) / 864e5) + 1; const dec = -23.44 * R * Math.cos((2 * Math.PI / 365) * (n + 10));
  const cos = clamp((Math.sin(e) * Math.sin(lat * R) - Math.sin(dec)) / (Math.cos(e) * Math.cos(lat * R)), -1, 1); const rising = solarElevation(new Date(at.getTime() + 6e4), lat, lon) * R > e; return (rising ? -1 : 1) * Math.acos(cos) / R;
}

const KEYS: { e: number; top: RGB; mid: RGB; low: RGB }[] = [
  { e: -18, top: hex("#050b17"), mid: hex("#0a1628"), low: hex("#14243a") }, { e: -9, top: hex("#0a1730"), mid: hex("#1a2b4c"), low: hex("#3a4668") }, { e: -2.4, top: hex("#182b50"), mid: hex("#3a4569"), low: hex("#b9764f") },
  { e: -1.8, top: hex("#a9b7cd"), mid: hex("#dcc6be"), low: hex("#ffc791") }, { e: 4, top: hex("#b2c5d9"), mid: hex("#e6d8cd"), low: hex("#ffdca6") }, { e: 14, top: hex("#b1cce0"), mid: hex("#d3e0e6"), low: hex("#f1ecdf") }, { e: 38, top: hex("#a9cae2"), mid: hex("#cbdee8"), low: hex("#e6eff2") },
];
const SUN: { e: number; c: RGB; p: number }[] = [{ e: -1, c: [1, .42, .16], p: 0 }, { e: 2, c: [1, .50, .21], p: .42 }, { e: 7, c: [1, .68, .38], p: .82 }, { e: 18, c: [1, .85, .65], p: 1 }, { e: 45, c: [1, .95, .87], p: 1.06 }];
const at = <T extends { e: number }>(k: T[], e: number): [T, T, number] => { let i = 0; while (i < k.length - 2 && e > k[i + 1]!.e) i++; return [k[i]!, k[i + 1]!, clamp((e - k[i]!.e) / (k[i + 1]!.e - k[i]!.e))]; };

export interface Sample { cloudPct?: number | null; rainMm?: number | null; windKmh?: number | null }
export function lightAt(when: Date, lat: number, lon: number, w: Sample = {}): Light {
  const elevation = solarElevation(when, lat, lon), azimuth = solarAzimuth(when, lat, lon); const rain = step(0, 2.5, w.rainMm ?? 0), cloud = Math.max(step(.25, 1, (w.cloudPct ?? 15) / 100), rain);
  const dark = elevation < -2.1; const e = elevation > -2.4 && elevation < -1.8 ? (dark ? -2.4 : -1.8) : elevation; // no half-lit sky on which neither dark nor white words would read
  const [a, b, t] = at(KEYS, e); let top = mix(a.top, b.top, t), mid = mix(a.mid, b.mid, t), low = mix(a.low, b.low, t);
  const moon = moonAt(when, lat, lon); const moonlight = elevation < -3 ? step(1, 22, moon.elevation) * moon.lit ** 1.6 * (1 - .85 * cloud) : 0;
  if (dark) { const k = moonlight * .9; top = mix(top, hex("#10274a"), k); mid = mix(mid, hex("#26476f"), k); low = mix(low, hex("#5d7c9c"), k * .9); }
  const grey = dark ? { top: hex("#0c141d"), mid: hex("#172230"), low: hex("#2a3644") } : { top: hex(rain > .4 ? "#aab6bf" : "#b9c6cf"), mid: hex(rain > .4 ? "#bfc9cf" : "#cfd8dc"), low: hex("#dde3e4") }; const g = cloud * .92; top = mix(top, grey.top, g); mid = mix(mid, grey.mid, g); low = mix(low, grey.low, g);
  const [p, q, u] = at(SUN, elevation); const day = elevation > -1; const body = elevation > -.8 ? "sun" : moon.elevation > 0 ? "moon" : "none";
  return { from: day ? { azimuth, elevation } : { azimuth: moon.azimuth, elevation: moon.elevation }, body, moon, moonlight, elevation, azimuth, cloud, rain, wind: w.windKmh ?? 6, dark, top, mid, low, sun: day ? mix(p.c, q.c, u) : hex("#a9c8f2"), power: day ? (p.p + (q.p - p.p) * u) * (1 - .93 * cloud) : moonlight * .30, glow: step(-7, 1, elevation) * (1 - step(10, 26, elevation)) * (1 - cloud) };
}
export const css = (c: RGB) => `rgb(${c.map((v) => Math.round(v * 255)).join(" ")})`;
/** WCAG contrast between two colours, for the tests that keep words readable on every sky. */
export const contrast = (a: RGB, b: RGB) => { const L = (c: RGB) => { const [r, g, l] = c.map((v) => (v <= .04045 ? v / 12.92 : ((v + .055) / 1.055) ** 2.4)); return .2126 * r! + .7152 * g! + .0722 * l!; }; const [x, y] = [L(a), L(b)].sort((m, n) => n - m); return (x! + .05) / (y! + .05); };
/** How much each of the five rendered sun directions counts at this moment. */
export const SUNS: readonly (readonly [number, number])[] = [[-62, 7], [-48, 28], [4, 50], [48, 28], [62, 7]];
export function weights(l: Pick<Light, "azimuth" | "elevation">): number[] {
  const v = (az: number, el: number) => [Math.sin(az * R) * Math.cos(el * R), Math.cos(az * R) * Math.cos(el * R), Math.sin(el * R)] as const; const s = v(clamp(l.azimuth, -95, 95), Math.max(0, l.elevation)); const w = SUNS.map(([a, e]) => { const q = v(a, e); return Math.exp(11 * (q[0] * s[0] + q[1] * s[1] + q[2] * s[2] - 1)); });
  const two = w.map((x, i) => [x, i] as const).sort((a, b) => b[0] - a[0]).slice(0, 2).map((x) => x[1]); const kept = w.map((x, i) => (two.includes(i) ? x : 0)); const sum = kept.reduce((a, b) => a + b, 0); return kept.map((x) => x / sum);
}
