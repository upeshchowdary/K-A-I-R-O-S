/**
 * One satellite square: fetched, read back into numbers, painted again.
 *
 * Earth Engine sends finished pictures. Each is turned back into the numbers it was painted from and then painted in
 * the colours of this app. The numbers are kept, so the words under the lens come from the same ground the lens shows.
 * Runs in a worker (ground.worker.ts), because a cheap phone needs about a tenth of a second for each square.
 */
import { getLocal } from "@/lib/api/client";

export type Kind = "latest" | "crops" | "water";
type Painted = Exclude<Kind, "latest">;
export type RGB = readonly [number, number, number];
/** `days`: for the latest picture, the three numbers of every second point that lib/maps/latest.ts turns into its day. */
export interface Square { value: Uint8Array; cover: Uint8Array | null; days?: Uint8ClampedArray }
export interface Ask { id: number; kind: Kind; at: string; date: string; origin: string }
/** a square that has left the screen makes way for those that are on it */
export interface Stop { stop: number }
export type Answer = { id: number; square: Square; picture: ImageBitmap } | { id: number; wrong: string };

export const SIZE = 256;
/** Values run from 0 to STEPS. NONE means the satellite saw nothing there, or no water. */
export const STEPS = 250;
export const NONE = 255;
/** Classes of Dynamic World that are not crops. */
export const WATER = 0;
export const HOUSES = 6;

/** The colours lib/maps/server/earthengine.ts paints with. Greenness runs 0 to 0.8, water 0 to 100% of the time. */
const EE_CROPS: RGB[] = [[196, 170, 132], [214, 205, 120], [142, 196, 102], [64, 154, 74], [18, 102, 48]];
const EE_WATER: RGB[] = [[186, 230, 253], [56, 189, 248], [29, 78, 216]];
/** Dynamic World: water, trees, grass, flooded plants, crops, shrub, built, bare, snow. */
const EE_COVER: RGB[] = [[65, 155, 223], [57, 125, 73], [136, 176, 83], [122, 135, 198], [228, 150, 53], [223, 195, 90], [196, 40, 27], [165, 155, 143], [179, 159, 225]];

/** Our colours: dry straw, through young green, to the deep green of a full crop. */
const CROPS: [number, RGB][] = [[0, [226, 172, 104]], [0.2, [250, 218, 120]], [0.4, [190, 224, 84]], [0.6, [70, 190, 84]], [0.82, [14, 150, 80]], [1, [0, 118, 68]]];
const WATERS: [number, RGB][] = [[0, [120, 208, 255]], [0.4, [58, 168, 255]], [1, [28, 104, 246]]];
const ramp = (stops: [number, RGB][]) => Array.from({ length: STEPS + 1 }, (_, i): RGB => {
  const t = i / STEPS;
  const k = Math.max(1, stops.findIndex(([at]) => at >= t));
  const [a, from] = stops[k - 1]!;
  const [b, to] = stops[k]!;
  const mix = (c: 0 | 1 | 2) => Math.round(from[c] + ((to[c] - from[c]) * (t - a)) / (b - a));
  return [mix(0), mix(1), mix(2)];
});
export const INK: Record<Painted, RGB[]> = { crops: ramp(CROPS), water: ramp(WATERS) };

/** Where a colour lies along the ramp it was painted with. */
function along(stops: RGB[], r: number, g: number, b: number) {
  let best = Infinity;
  let at = 0;
  for (let i = 0; i < stops.length - 1; i++) {
    const p = stops[i]!;
    const q = stops[i + 1]!;
    const x = q[0] - p[0];
    const y = q[1] - p[1];
    const z = q[2] - p[2];
    const t = Math.min(1, Math.max(0, ((r - p[0]) * x + (g - p[1]) * y + (b - p[2]) * z) / (x * x + y * y + z * z)));
    const off = (r - p[0] - t * x) ** 2 + (g - p[1] - t * y) ** 2 + (b - p[2] - t * z) ** 2;
    if (off < best) { best = off; at = (i + t) / (stops.length - 1); }
  }
  return Math.round(at * STEPS);
}
function nearest(r: number, g: number, b: number) {
  let best = Infinity;
  let at = 0;
  for (let i = 0; i < EE_COVER.length; i++) {
    const c = EE_COVER[i]!;
    const off = (r - c[0]) ** 2 + (g - c[1]) ** 2 + (b - c[2]) ** 2;
    if (off < best) { best = off; at = i; }
  }
  return at;
}

/** One picture. The service draws it on demand and now and then gives up: one more try, unless the square has left the screen or was refused. */
async function fetched(url: string, stop?: AbortSignal) {
  const get = async () => (await getLocal(url, stop, "default")).blob();
  try { return await get(); } catch (e) {
    if (stop?.aborted || /: 4\d\d$/.test(String(e))) throw e;
    await new Promise((r) => setTimeout(r, 1500));
    if (stop?.aborted) throw e;
    return get();
  }
}
async function pixels(url: string, stop?: AbortSignal) {
  const picture = await createImageBitmap(await fetched(url, stop), { colorSpaceConversion: "none", premultiplyAlpha: "none" });
  const paper = typeof OffscreenCanvas === "undefined" ? Object.assign(document.createElement("canvas"), { width: SIZE, height: SIZE }) : new OffscreenCanvas(SIZE, SIZE);
  const ctx = paper.getContext("2d", { willReadFrequently: true }) as CanvasRenderingContext2D;
  ctx.drawImage(picture, 0, 0);
  picture.close();
  return ctx.getImageData(0, 0, SIZE, SIZE).data;
}
function read(px: Uint8ClampedArray, to: (r: number, g: number, b: number) => number) {
  const out = new Uint8Array(SIZE * SIZE);
  for (let i = 0; i < out.length; i++) out[i] = px[i * 4 + 3]! < 128 ? NONE : to(px[i * 4]!, px[i * 4 + 1]!, px[i * 4 + 2]!);
  return out;
}

/** A soft average over five squares each way, twice for water, whose squares are three times as large. The satellite sees steps; land has edges. */
function soften(from: Float32Array, more: boolean) {
  const pass = (a: Float32Array, step: number, line: number) => {
    const out = new Float32Array(a.length);
    for (let i = 0; i < SIZE; i++) for (let j = 0; j < SIZE; j++) {
      let sum = 0;
      for (let k = -2; k <= 2; k++) sum += a[i * line + Math.min(SIZE - 1, Math.max(0, j + k)) * step]!;
      out[i * line + j * step] = sum / 5;
    }
    return out;
  };
  const once = (a: Float32Array) => pass(pass(a, 1, SIZE), SIZE, 1);
  return more ? once(once(from)) : once(from);
}
const edge = (x: number) => { const t = Math.min(1, Math.max(0, (x - 0.32) / 0.36)); return t * t * (3 - 2 * t); };

function paint(kind: Painted, s: Square) {
  const img = new ImageData(SIZE, SIZE);
  const n = s.value.length;
  const wet = kind === "water";
  // how much of the ground here is water (or, for crops, is neither water nor a house: there the photograph shows)
  const part = new Float32Array(n);
  const sum = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const v = s.value[i]!;
    const cover = s.cover?.[i];
    part[i] = v === NONE || cover === WATER ? 0 : cover === HOUSES ? 0.3 : 1;
    sum[i] = v === NONE ? 0 : v;
  }
  const much = soften(part, wet);
  const mean = wet ? soften(sum, true) : null;
  for (let i = 0; i < n; i++) {
    // Smoothing may soften a valid edge, but must never colour masked ground.
    if (s.value[i] === NONE || s.cover?.[i] === WATER || s.cover?.[i] === HOUSES) continue;
    const a = much[i]!;
    if (a < 0.05) continue;
    const c = INK[kind][Math.min(STEPS, Math.round(mean ? mean[i]! / a : sum[i]!))]!;
    img.data[i * 4] = c[0];
    img.data[i * 4 + 1] = c[1];
    img.data[i * 4 + 2] = c[2];
    img.data[i * 4 + 3] = 255 * edge(a);
  }
  return createImageBitmap(img);
}

/** the latest picture is not measured, only dated */
const NOTHING = new Uint8Array(0);
/** Its days are kept at every second point: 20 m apart, in a quarter of the memory. */
export const DAYS = SIZE / 2;
function everySecond(px: Uint8ClampedArray) {
  const from = new Uint32Array(px.buffer, px.byteOffset, SIZE * SIZE), to = new Uint32Array(DAYS * DAYS);
  for (let y = 0; y < DAYS; y++) for (let x = 0; x < DAYS; x++) to[y * DAYS + x] = from[y * 2 * SIZE + x * 2]!;
  return new Uint8ClampedArray(to.buffer);
}

export async function make({ kind, at, date, origin }: Omit<Ask, "id">, stop?: AbortSignal): Promise<{ square: Square; picture: ImageBitmap }> {
  const ee = (layer: string, when: string) => pixels(`${origin}/api/maps/ee/tiles/${layer}/${at}${when}`, stop);
  if (kind === "latest") {
    // the picture and its day come together or not at all: a picture without its day is not shown
    const [picture, days] = await Promise.all([fetched(`${origin}/api/maps/ee/tiles/latest/${at}?date=${date}`, stop).then((b) => createImageBitmap(b)), ee("latest_days", `?date=${date}`)]);
    return { square: { value: NOTHING, cover: null, days: everySecond(days) }, picture };
  }
  let square: Square;
  if (kind === "water") square = { value: read(await ee("surface_water", ""), (r, g, b) => along(EE_WATER, r, g, b)), cover: null };
  else {
    // greenness alone cannot tell a pond from bare soil, so what covers the ground is read beside it
    const [green, cover] = await Promise.all([ee("ndvi", `?date=${date}`), ee("land_cover", `?date=${date}`).catch(() => null)]);
    square = { value: read(green, (r, g, b) => along(EE_CROPS, r, g, b)), cover: cover && read(cover, nearest) };
  }
  return { square, picture: await paint(kind, square) };
}
