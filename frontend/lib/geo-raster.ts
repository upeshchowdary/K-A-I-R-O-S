/** Reading the north-up Web Mercator satellite rasters: pixel <-> lon/lat, area and zonal statistics. */
export type BBox = [number, number, number, number]; // west, south, east, north
export type LonLat = [number, number];
export interface Raster { data: Uint8ClampedArray; width: number; height: number; bbox: BBox }

const R = 6378137;
const mercY = (lat: number) => Math.log(Math.tan(Math.PI / 4 + (lat * Math.PI) / 360));

export function toPixel([lon, lat]: LonLat, { width, height, bbox: [w, s, e, n] }: Omit<Raster, "data">): [number, number] {
  return [((lon - w) / (e - w)) * width, ((mercY(n) - mercY(lat)) / (mercY(n) - mercY(s))) * height];
}

/** NDVI / NDMI at a point; null outside the image or under cloud, shadow or missing data. */
export function sample(raster: Raster, at: LonLat): { ndvi: number; ndmi: number } | null {
  const [x, y] = toPixel(at, raster);
  if (x < 0 || y < 0 || x >= raster.width || y >= raster.height) return null;
  const i = (Math.floor(y) * raster.width + Math.floor(x)) * 4;
  return raster.data[i + 2]! < 128 ? null : { ndvi: decode(raster.data[i]!), ndmi: decode(raster.data[i + 1]!) };
}
export const decode = (byte: number) => byte / 127.5 - 1;

export interface Stats { pixels: number; validPct: number; ndvi: [number, number, number] | null; ndmi: [number, number, number] | null }

/** [min, mean, max] over the pixel centres inside the ring. */
export function zonal(raster: Raster, ring: LonLat[]): Stats {
  const pts = ring.map((p) => toPixel(p, raster));
  const xs = pts.map((p) => p[0]), ys = pts.map((p) => p[1]);
  const acc = { ndvi: [2, 0, -2], ndmi: [2, 0, -2] };
  let pixels = 0, valid = 0;
  for (let y = Math.max(0, Math.floor(Math.min(...ys))); y < Math.min(raster.height, Math.ceil(Math.max(...ys))); y++) {
    for (let x = Math.max(0, Math.floor(Math.min(...xs))); x < Math.min(raster.width, Math.ceil(Math.max(...xs))); x++) {
      if (!inside(x + 0.5, y + 0.5, pts)) continue;
      pixels++;
      const i = (y * raster.width + x) * 4;
      if (raster.data[i + 2]! < 128) continue;
      valid++;
      for (const [key, v] of [["ndvi", decode(raster.data[i]!)], ["ndmi", decode(raster.data[i + 1]!)]] as const) {
        const a = acc[key];
        a[0] = Math.min(a[0]!, v); a[1] = a[1]! + v; a[2] = Math.max(a[2]!, v);
      }
    }
  }
  const done = (a: number[]): [number, number, number] | null => (valid ? [a[0]!, a[1]! / valid, a[2]!] : null);
  return { pixels, validPct: pixels ? Math.round((valid / pixels) * 100) : 0, ndvi: done(acc.ndvi), ndmi: done(acc.ndmi) };
}

function inside(x: number, y: number, ring: [number, number][]): boolean {
  let hit = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [xi, yi] = ring[i]!, [xj, yj] = ring[j]!;
    if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) hit = !hit;
  }
  return hit;
}

/** Ground area of a small ring in acres (local equirectangular projection). */
export function acres(ring: LonLat[]): number {
  if (ring.length < 3) return 0;
  const k = Math.cos((ring.reduce((s, p) => s + p[1], 0) / ring.length) * Math.PI / 180);
  const m = ring.map(([lon, lat]) => [(lon * Math.PI * R * k) / 180, (lat * Math.PI * R) / 180]);
  let a = 0;
  for (let i = 0, j = m.length - 1; i < m.length; j = i++) a += m[j]![0]! * m[i]![1]! - m[i]![0]! * m[j]![1]!;
  return Math.abs(a / 2) / 4046.8564224;
}
