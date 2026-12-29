import { passOf, type Pass } from "@/lib/maps/latest";
import type { Point } from "./data";
import { boxOf, within } from "./land";
/** What the satellites measured under the map: brought in square by square, and read out in words. */
import { DAYS, HOUSES, INK, make, NONE, SIZE, STEPS, WATER, type Answer, type Ask, type Kind, type RGB, type Square, type Stop } from "./squares";

/** The satellite sees 10 m squares. Closer than this level there is nothing more to fetch. */
export const DEEPEST = 14;
/** How many of each stay readable. More than a large, fine screen shows of one picture: a square in view must never lose its words. */
const KEEP: Record<Kind, number> = { latest: 220, crops: 120, water: 120 };
const squares: Record<Kind, Map<string, Square>> = { latest: new Map(), crops: new Map(), water: new Map() };
/** The page with the map is gone: its numbers go too. */
export const forget = () => Object.values(squares).forEach((x) => x.clear());

/** The worker, or `null` where the browser has none: then the page does the work itself. */
let hand: Worker | null | undefined;
const waiting = new Map<number, { ok: (r: { square: Square; picture: ImageBitmap }) => void; no: (e: Error) => void }>();
let count = 0;
/** Without work for half a minute it is ended; the next question starts a new one. */
let rest: ReturnType<typeof setTimeout> | undefined;
function resting() {
  clearTimeout(rest);
  if (!waiting.size) rest = setTimeout(() => { if (waiting.size) return; hand?.terminate(); hand = undefined; }, 30_000);
}
function worker() {
  if (hand !== undefined) return hand;
  hand = null;
  if (typeof Worker === "undefined" || typeof OffscreenCanvas === "undefined") return hand;
  const w = new Worker(new URL("./ground.worker.ts", import.meta.url), { type: "module" });
  w.onmessage = ({ data }: MessageEvent<Answer>) => {
    const who = waiting.get(data.id);
    waiting.delete(data.id);
    if ("wrong" in data) who?.no(new Error(data.wrong)); else who?.ok(data);
    resting();
  };
  w.onerror = () => { hand = null; waiting.forEach((x) => x.no(new Error("worker stopped"))); waiting.clear(); };
  return (hand = w);
}
/** One square, read and painted. Also used to cut single fields out of it (../land/photo.ts). */
export function bring(ask: Omit<Ask, "id">, stop?: AbortSignal) {
  clearTimeout(rest);
  const w = worker();
  if (!w) return make(ask, stop);
  return new Promise<{ square: Square; picture: ImageBitmap }>((ok, no) => { const id = ++count; waiting.set(id, { ok, no }); w.postMessage({ id, ...ask } satisfies Ask); stop?.addEventListener("abort", () => { if (waiting.delete(id)) { w.postMessage({ stop: id } satisfies Stop); resting(); no(new DOMException("left the screen", "AbortError")); } }, { once: true }); });
}

/** Lets MapLibre ask for ground://crops/14/11874/7436?date=2026-12-10 */
let known = false;
export function teach(ml: typeof import("maplibre-gl")) {
  if (known) return;
  known = true;
  ml.addProtocol("ground", async ({ url }, gone) => {
    const u = new URL(url);
    const kind = u.host as Kind;
    const at = u.pathname.slice(1);
    const date = u.searchParams.get("date") ?? "";
    const { square, picture } = await bring({ kind, at, date, origin: location.origin }, gone.signal);
    const kept = squares[kind], key = `${at}?${date}`;
    kept.delete(key); kept.set(key, square);
    if (kept.size > KEEP[kind]) kept.delete(kept.keys().next().value!);
    return { data: picture };
  });
}

/** The day of the latest picture at a point. Undefined while it is on its way, null where every pass was too cloudy. */
export function passAt(lng: number, lat: number, date: string): Pass | null | undefined {
  for (let z = DEEPEST; z > 5; z--) {
    const n = 2 ** z, x = ((lng + 180) / 360) * n, y = ((1 - Math.asinh(Math.tan((lat * Math.PI) / 180)) / Math.PI) / 2) * n;
    const days = squares.latest.get(`${z}/${Math.floor(x)}/${Math.floor(y)}?${date}`)?.days;
    if (!days) continue;
    const i = (Math.floor((y % 1) * DAYS) * DAYS + Math.floor((x % 1) * DAYS)) * 4;
    return days[i + 3]! < 128 ? null : passOf(date, days[i]!, days[i + 1]!, days[i + 2]!);
  }
  return undefined;
}

/** The value at a point, averaged over 30 m so that one odd square does not decide. */
function valueAt(kind: Exclude<Kind, "latest">, lng: number, lat: number, date: string) {
  for (let z = DEEPEST; z > 5; z--) {
    const n = 2 ** z;
    const x = ((lng + 180) / 360) * n;
    const y = ((1 - Math.asinh(Math.tan((lat * Math.PI) / 180)) / Math.PI) / 2) * n;
    const s = squares[kind].get(`${z}/${Math.floor(x)}/${Math.floor(y)}?${date}`);
    if (!s) continue;
    const px = Math.floor((x % 1) * SIZE);
    const py = Math.floor((y % 1) * SIZE);
    const center = py * SIZE + px;
    if (s.value[center] === NONE) return { value: null, cover: s.cover?.[center] };
    let sum = 0;
    let seen = 0;
    for (let j = -1; j <= 1; j++) for (let i = -1; i <= 1; i++) {
      const v = s.value[Math.min(SIZE - 1, Math.max(0, py + j)) * SIZE + Math.min(SIZE - 1, Math.max(0, px + i))]!;
      if (v !== NONE) { sum += v; seen++; }
    }
    return { value: seen > 4 ? sum / seen / STEPS : null, cover: s.cover?.[py * SIZE + px] };
  }
  return undefined;
}

export type Crop = "strong" | "growing" | "thin" | "bare" | "water" | "houses" | "cloud";
export type Wet = "always" | "often" | "rare" | "dry";
export interface Found<T> { is: T; ink?: string }
const css = (c: RGB) => `rgb(${c.join(" ")})`;

/** Undefined while that square is still on its way. The limits are the ones in lib/maps/layerCatalog.ts. */
export function cropAt(lng: number, lat: number, date: string): Found<Crop> | undefined {
  const p = valueAt("crops", lng, lat, date);
  if (!p) return undefined;
  if (p.cover === WATER) return { is: "water" };
  if (p.cover === HOUSES) return { is: "houses" };
  if (p.value === null) return { is: "cloud" };
  const greenness = p.value * 0.8;
  return { is: greenness < 0.15 ? "bare" : greenness < 0.3 ? "thin" : greenness < 0.5 ? "growing" : "strong", ink: css(INK.crops[Math.round(p.value * STEPS)]!) };
}
export function waterAt(lng: number, lat: number): Found<Wet> | undefined {
  const p = valueAt("water", lng, lat, "");
  if (!p) return undefined;
  if (p.value === null) return { is: "dry" };
  return { is: p.value >= 0.75 ? "always" : p.value >= 0.25 ? "often" : "rare", ink: css(INK.water[Math.round(p.value * STEPS)]!) };
}

/** How the ground inside a circle divides up, counted on an even grid of points. Undefined until most of it has arrived. */
export type Share = { is: Crop | Wet; part: number; ink?: string };
export function sharesIn(view: "crops" | "water", ring: Point[], date: string): Share[] | undefined {
  const N = 24;
  const [west, south, east, north] = boxOf(ring);
  const count = new Map<Crop | Wet, { n: number; ink?: string }>();
  let asked = 0;
  let known = 0;
  for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
    const lng = west + (east - west) * (i + 0.5) / N;
    const lat = south + (north - south) * (j + 0.5) / N;
    if (!within(ring, [lng, lat])) continue;
    asked++;
    const f = view === "crops" ? cropAt(lng, lat, date) : waterAt(lng, lat);
    if (!f) continue;
    known += 1;
    const c = count.get(f.is) ?? { n: 0 };
    c.n += 1;
    count.set(f.is, c);
  }
  if (!asked || known < asked * 0.8) return undefined;
  const order: (Crop | Wet)[] = view === "crops" ? ["strong", "growing", "thin", "bare", "water", "houses", "cloud"] : ["always", "often", "rare", "dry"];
  return order.flatMap((is) => { const c = count.get(is); return c ? [{ is, part: c.n / asked }] : []; });
}
