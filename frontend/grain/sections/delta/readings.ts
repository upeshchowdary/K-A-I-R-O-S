/** Real readings from the 10 December pass, one value for each 10 m pixel. Same numbers the picture is drawn from. */
import { decode, grey } from "../../lib/frames";
import { BBOX, LAND, PLACES } from "./places";
export interface Grid { w: number; h: number; d: Uint8Array }
export interface Data { health: Grid; mask: Grid; leaf: Grid; height: Grid }
export interface Reading { field: boolean; health: number; water: number; place: string; at: string }

const idle = () => new Promise<void>((r) => setTimeout(r, 0));
const AS_IS: ImageBitmapOptions = { colorSpaceConversion: "none", premultiplyAlpha: "none" };
/** Decoded in a worker; on the page itself only if that fails. */
export const bitmap = (src: string) => decode(src, AS_IS).catch(async () => { const i = new Image(); i.decoding = "async"; i.src = src; await i.decode(); return createImageBitmap(i, AS_IS); });
/** The grey values of a picture, read in a worker; where that fails, here, in strips so no single task is long. */
export async function grid(src: string): Promise<Grid> {
  const far = await grey(src).catch(() => null); if (far) return { w: far.width, h: far.height, d: far.data };
  const b = await bitmap(src), w = b.width, h = b.height, S = 214, c = document.createElement("canvas"); c.width = w; c.height = S; const x = c.getContext("2d", { willReadFrequently: true })!; const d = new Uint8Array(w * h);
  for (let y = 0; y < h; y += S) { const n = Math.min(S, h - y); x.drawImage(b, 0, y, w, n, 0, 0, w, n); const p = x.getImageData(0, 0, w, n).data; for (let i = 0, o = y * w; i < w * n; i++) d[o + i] = p[i * 4]!; await idle(); }
  b.close(); return { w, h, d };
}
const sample = (g: Grid, x: number, z: number) => { const i = Math.floor((x / LAND.x + 0.5) * g.w), j = Math.floor((z / LAND.z + 0.5) * g.h); return i < 0 || j < 0 || i >= g.w || j >= g.h ? null : g.d[j * g.w + i]!; };
export const inside = (x: number, z: number, m = 0.6) => Math.abs(x) < LAND.x / 2 - m && Math.abs(z) < LAND.z / 2 - m;
export const heightAt = (d: Data | null, x: number, z: number) => (d ? ((sample(d.height, x, z) ?? 0) / 1000) * LAND.exaggeration : 0);

const merc = (lat: number) => Math.log(Math.tan(Math.PI / 4 + (lat * Math.PI) / 360)); const N = merc(BBOX.n), S = merc(BBOX.s);
export const toXZ = (lon: number, lat: number) => [((lon - BBOX.w) / (BBOX.e - BBOX.w) - 0.5) * LAND.x, ((N - merc(lat)) / (N - S) - 0.5) * LAND.z] as const;
const toLonLat = (x: number, z: number) => { const m = N - (z / LAND.z + 0.5) * (N - S); return [BBOX.w + (x / LAND.x + 0.5) * (BBOX.e - BBOX.w), (Math.atan(Math.exp(m)) * 360) / Math.PI - 90] as const; };
const TOWNS = PLACES.map(([name, lon, lat]) => { const [x, z] = toXZ(lon, lat); return { name, x, z }; });
const WIND = ["north", "north-east", "east", "south-east", "south", "south-west", "west", "north-west"];
export function describe(x: number, z: number) {
  let best = TOWNS[0]!, d = Infinity; for (const t of TOWNS) { const q = Math.hypot(x - t.x, z - t.z); if (q < d) { d = q; best = t; } }
  const w = WIND[Math.round(((Math.atan2(x - best.x, -(z - best.z)) * 4) / Math.PI + 8)) % 8]!; return d < 0.3 ? `At ${best.name}` : `${d.toFixed(1)} km ${w} of ${best.name}`;
}
export function read(d: Data, x: number, z: number): Reading {
  const m = sample(d.mask, x, z) ?? 0, v = sample(d.health, x, z) ?? 127, q = sample(d.leaf, x, z) ?? 127, [lon, lat] = toLonLat(x, z);
  return { field: m >= 60 && m <= 124, health: Math.max(0, v / 127.5 - 1), water: q / 127.5 - 1, place: describe(x, z), at: `${lat.toFixed(3)}° N, ${lon.toFixed(3)}° E` };
}
