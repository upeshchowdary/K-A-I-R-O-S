import { NextResponse } from "next/server";
import { drawnAt, type Citation } from "@/lib/maps/photo-day";
import { cached } from "@/lib/maps/server/cache";

export const runtime = "nodejs";

export interface ImageryInfo {
  /** ISO date the photograph was taken, when the provider says */
  date: string | null;
  /** metres per pixel */
  resolutionM: number | null;
  /** horizontal position accuracy in metres (CE90, as Esri publishes it) */
  accuracyM: number | null;
  /** the satellite or mosaic, e.g. "Vivid Mosaic Metro" */
  product: string | null;
  /** the company, e.g. "Vantor" */
  provider: string | null;
}

const NOTHING: ImageryInfo = { date: null, resolutionM: null, accuracyM: null, product: null, provider: null };
const CITATIONS = "https://services.arcgisonline.com/arcgis/rest/services/World_Imagery/MapServer/4/query";

/**
 * Which photograph Esri World Imagery shows at a point and zoom: its capture date, pixel size and position accuracy,
 * from Esri's own citation layer. Cached per ~10 m cell and zoom band, so panning does not hit Esri every time.
 */
export async function GET(req: Request) {
  const { searchParams } = new URL(req.url);
  const lat = Number(searchParams.get("lat"));
  const lon = Number(searchParams.get("lon"));
  const z = Math.max(0, Math.min(19, Math.round(Number(searchParams.get("z") ?? 17)) || 0));
  if (!Number.isFinite(lat) || !Number.isFinite(lon) || Math.abs(lat) > 85 || Math.abs(lon) > 180) {
    return NextResponse.json({ error: "Valid lat and lon required" }, { status: 400 });
  }
  const enlarged = searchParams.get("enlarged") === "1";
  const key = `imagery:${lat.toFixed(4)},${lon.toFixed(4)}:${z}:${enlarged}`;
  // null: Esri did not answer. That is asked again soon, and never kept as "no date".
  const info = await cached<ImageryInfo | null>(key, (x) => (x ? 6 * 3600_000 : 60_000), async () => {
    const q = new URLSearchParams({
      geometry: `${lon},${lat}`,
      geometryType: "esriGeometryPoint",
      inSR: "4326",
      spatialRel: "esriSpatialRelIntersects",
      outFields: "SRC_DATE,SRC_RES,SRC_ACC,NICE_NAME,NICE_DESC,MinMapLevel,MaxMapLevel",
      returnGeometry: "false",
      f: "json",
    });
    try {
      const res = await fetch(`${CITATIONS}?${q}`, { signal: AbortSignal.timeout(8000) });
      if (!res.ok) return null;
      const body = (await res.json()) as {
        features?: { attributes: Citation }[];
      };
      if (!body.features) return null;
      const a = drawnAt(body.features.map((f) => f.attributes), z, enlarged);
      if (!a) return NOTHING;
      const d = a.SRC_DATE ? String(a.SRC_DATE) : null;
      return {
        date: d && d.length === 8 ? `${d.slice(0, 4)}-${d.slice(4, 6)}-${d.slice(6, 8)}` : null,
        resolutionM: a.SRC_RES,
        accuracyM: a.SRC_ACC,
        product: a.NICE_NAME,
        provider: a.NICE_DESC,
      };
    } catch {
      return null;
    }
  });
  return NextResponse.json(info ?? NOTHING, { headers: { "cache-control": info ? "public, max-age=3600, s-maxage=86400" : "no-store" } });
}
