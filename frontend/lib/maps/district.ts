/** Which district a point lies in. Kept apart from agro.ts: the outlines weigh 278 KB and only the server asks. */
import { AP_DISTRICTS, type ApDistrictSpec } from "./apRegistry";
import districts from "./ap-districts.json";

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

export function findDistrictByPoint(lon: number, lat: number): ApDistrictSpec | null {
  const name = districtNameAt(lon, lat);
  return name ? AP_DISTRICTS.find((d) => d.name === name) ?? null : null;
}
