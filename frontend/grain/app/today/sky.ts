/** The line the sun and the moon travel, laid across the picture. Pure numbers, so the drawing, the handle and the light all agree. */
import { solarElevation } from "@/lib/sky"; import { moonAt } from "../stage/moon"; import { DEFAULT_POINT } from "../data";
export const BACK = 2, SPAN = 28; // hours shown before now, and altogether
export interface Frame { /** the highest either body climbs in the window, degrees */ peak: number; /** pixel box of the sky the paths may use */ x0: number; x1: number; top: number; horizon: number; w: number; h: number }
const { lat, lon } = DEFAULT_POINT; export const sunAt = (t: number) => solarElevation(new Date(t), lat, lon); export const moonEl = (t: number) => moonAt(new Date(t), lat, lon).elevation;
export function peakOf(start: number) { let p = 40; for (let i = 0; i <= SPAN * 2; i++) { const t = start + i * 18e5; p = Math.max(p, sunAt(t), moonEl(t)); } return p; }
export const xOf = (t: number, start: number, f: Frame) => f.x0 + ((t - start) / (SPAN * 36e5)) * (f.x1 - f.x0); export const tOf = (x: number, start: number, f: Frame) => start + ((x - f.x0) / (f.x1 - f.x0)) * SPAN * 36e5;
/** Height on the picture. Low heights are stretched a little, so the sun clears the trees soon after it rises; below the ground the path is flattened. */
export const yOf = (el: number, f: Frame) => (el >= 0 ? f.horizon - Math.min(1, el / f.peak) ** .74 * (f.horizon - f.top) : f.horizon + Math.min(1, -el / 72) ** .8 * Math.min(54, (f.h - f.horizon) * .22));
export interface Bit { d: string; up: boolean }
/** The path in pieces, split where it crosses the tree line. */
export function path(el: (t: number) => number, start: number, f: Frame): Bit[] { const n = 168; const out: { pts: string[]; up: boolean }[] = []; let prev: [number, number, boolean] | null = null; for (let i = 0; i <= n; i++) { const t = start + (i / n) * SPAN * 36e5, e = el(t), up = e >= 0; const p: [number, number, boolean] = [xOf(t, start, f), yOf(e, f), up]; if (!prev || prev[2] !== up) { out.push({ pts: prev ? [`${prev[0].toFixed(1)} ${prev[1].toFixed(1)}`] : [], up }); } out.at(-1)!.pts.push(`${p[0].toFixed(1)} ${p[1].toFixed(1)}`); prev = p; } return out.map((b) => ({ d: "M" + b.pts.join("L"), up: b.up })); }
/** When the sun crosses the tree line inside the window. */
export function crossings(start: number): { t: number; rise: boolean }[] { const out = []; let a = sunAt(start) + .833; for (let k = 1; k <= SPAN * 30; k++) { const t = start + k * 12e4, b = sunAt(t) + .833; if (a < 0 !== b < 0) out.push({ t, rise: b >= 0 }); a = b; } return out; }
/** What stands in the sky at a moment, and where on the picture. */
export function bodyAt(t: number, start: number, f: Frame) { const s = sunAt(t), m = moonEl(t); const kind = s > -.8 ? "sun" as const : m > 0 ? "moon" as const : "none" as const; return { kind, x: xOf(t, start, f), y: yOf(kind === "moon" ? m : s, f) }; }
