/** A field cut out of the satellite photograph, or out of the greenness picture, along its own outline. */
import { IMAGERY } from "@/features/atlas/engine/sources";
import type { ImageryInfo } from "@/app/api/maps/imagery/route";
import { localJson } from "@/lib/api/client";
import { bring } from "../maps/ground";
import type { Box, LngLat, XY } from "./cut";

export type Layer = "photo" | "green";
const SIZE = 256;
const across = (lng: number, z: number) => ((lng + 180) / 360) * 2 ** z, down = (lat: number, z: number) => ((1 - Math.asinh(Math.tan((lat * Math.PI) / 180)) / Math.PI) / 2) * 2 ** z;
type Tile = { img: CanvasImageSource; sx: number; sy: number; s: number };

const pictures = new Map<string, Promise<HTMLImageElement>>();
function picture(z: number, x: number, y: number) {
  const key = `${z}/${y}/${x}`, old = pictures.get(key);
  if (old) return old;
  const job = new Promise<HTMLImageElement>((ok, no) => { const i = new Image(); i.decoding = "async"; i.onload = () => ok(i); i.onerror = () => no(new Error(key)); i.src = `${IMAGERY.tiles[0].replace("{z}", String(z)).replace("{y}", String(y)).replace("{x}", String(x))}?blankTile=false`; });
  pictures.set(key, job); if (pictures.size > 160) pictures.delete(pictures.keys().next().value!);
  job.catch(() => { setTimeout(() => pictures.delete(key), 30_000); });
  return job;
}
/** Where the sharpest photograph was never taken, the part of the next one up. */
async function photoTile(z: number, x: number, y: number, up = 0): Promise<Tile> {
  try { const n = 2 ** up, s = SIZE / n; return { img: await picture(z - up, Math.floor(x / n), Math.floor(y / n)), sx: (x % n) * s, sy: (y % n) * s, s }; }
  catch (e) { if (up >= 4) throw e; return photoTile(z, x, y, up + 1); }
}
/**
 * The closest photograph is in many places a much older one: trees that stand in the wider picture are gone in it. It is used only
 * where the provider says its day, and that day is not before the wider picture's. So a field never changes its crop when it grows on the page.
 */
const WIDER = IMAGERY.maxzoom - 1;
const deepest = new Map<string, Promise<number>>();
function closest(lng: number, lat: number): Promise<number> {
  const cell = `lat=${lat.toFixed(2)}&lon=${lng.toFixed(2)}`, old = deepest.get(cell);
  if (old) return old;
  const day = (z: number) => localJson<ImageryInfo>(`/api/maps/imagery?${cell}&z=${z}`, { signal: AbortSignal.timeout(5000) }).then((r) => r.data?.date ?? null, () => null);
  const job = Promise.all([day(WIDER), day(IMAGERY.maxzoom)]).then(([wide, close]) => (wide && close && close >= wide ? IMAGERY.maxzoom : WIDER));
  deepest.set(cell, job); return job;
}
const greens = new Map<string, Promise<ImageBitmap>>();
function greenTile(x: number, y: number, day: string): Promise<Tile> {
  const at = `14/${x}/${y}`, key = `${at}?${day}`;
  let job = greens.get(key);
  if (!job) { job = bring({ kind: "crops", at, date: day, origin: location.origin }).then((r) => r.picture); greens.set(key, job); if (greens.size > 24) greens.delete(greens.keys().next().value!); job.catch(() => greens.delete(key)); }
  return job.then((img) => ({ img, sx: 0, sy: 0, s: SIZE }));
}

/** `dense` is how many picture points one metre gets. Throws when not one piece of the picture came. */
export async function cutOut(f: { lnglat: LngLat[]; ring: XY[]; box: Box }, dense: number, layer: Layer, day: string | null): Promise<HTMLCanvasElement> {
  const lngs = f.lnglat.map((p) => p[0]), lats = f.lnglat.map((p) => p[1]), W = Math.min(...lngs), E = Math.max(...lngs), S = Math.min(...lats), N = Math.max(...lats);
  const d = Math.min(dense, 1500 / Math.max(f.box.w, f.box.h, 1)), cv = document.createElement("canvas"), c = cv.getContext("2d")!;
  cv.width = Math.max(2, Math.ceil(f.box.w * d)); cv.height = Math.max(2, Math.ceil(f.box.h * d));
  c.imageSmoothingQuality = "high";
  const lay = async (z: number, tile: (x: number, y: number) => Promise<Tile>) => {
    const x0 = across(W, z), x1 = across(E, z), y0 = down(N, z), y1 = down(S, z), kx = cv.width / (x1 - x0), ky = cv.height / (y1 - y0), jobs: Promise<boolean>[] = [];
    for (let x = Math.floor(x0); x <= Math.floor(x1); x += 1) for (let y = Math.floor(y0); y <= Math.floor(y1); y += 1) jobs.push(tile(x, y).then((t) => { c.drawImage(t.img, t.sx, t.sy, t.s, t.s, (x - x0) * kx, (y - y0) * ky, kx + 0.6, ky + 0.6); return true; }, () => false));
    if (!(await Promise.all(jobs)).some(Boolean)) throw new Error("no picture");
  };
  const perTile = 40_075_017 * Math.cos((((N + S) / 2) * Math.PI) / 180);
  const wish = Math.ceil(Math.log2((perTile * d) / SIZE) - 0.25);
  let z = Math.max(12, wish > WIDER ? await closest((W + E) / 2, (N + S) / 2) : wish);
  while (z > 12 && (across(E, z) - across(W, z) + 1) * (down(S, z) - down(N, z) + 1) > 30) z -= 1;
  const photo = (x: number, y: number) => photoTile(z, x, y);
  if (layer === "photo") await lay(z, photo);
  else {
    // the photograph stays underneath, in grey, so the bunds and trees can still be found
    await lay(z, photo).catch(() => { c.fillStyle = "#c9d1cc"; c.fillRect(0, 0, cv.width, cv.height); });
    c.globalCompositeOperation = "saturation"; c.fillStyle = "#808080"; c.fillRect(0, 0, cv.width, cv.height); c.globalCompositeOperation = "source-over";
    c.globalAlpha = 0.78;
    await lay(14, (x, y) => greenTile(x, y, day!));
    c.globalAlpha = 1;
  }
  c.globalCompositeOperation = "destination-in"; c.fillStyle = "#000"; c.beginPath();
  f.ring.forEach(([x, y], i) => { const px = ((x - f.box.x) / f.box.w) * cv.width, py = ((y - f.box.y) / f.box.h) * cv.height; if (i) c.lineTo(px, py); else c.moveTo(px, py); });
  c.closePath(); c.fill();
  return cv;
}
