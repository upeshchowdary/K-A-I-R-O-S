import { NextResponse } from "next/server";
import { getAuthenticatedAccount } from "@/lib/maps/server/auth";
import { ensureMapSchema } from "@/lib/maps/server/db";
import { isInsideAndhraPradesh, searchLocations, suggestLocations } from "@/lib/maps/server/geo";
import type { SearchPlaceResult } from "@/lib/maps/types";

export const runtime = "nodejs";

export async function GET(req: Request) {
  const { searchParams } = new URL(req.url);
  const q = (searchParams.get("q") ?? "").trim();
  if (q.length < 2) {
    return NextResponse.json({ results: [], message: "Enter at least 2 characters to search." });
  }

  const results: SearchPlaceResult[] = [];
  const ql = q.toLowerCase();

  // Search authenticated user's saved farms & fields first
  try {
    const account = await getAuthenticatedAccount(req);
    if (account) {
      const pool = await ensureMapSchema();
      const fieldMatches = await pool.query<{
        id: string;
        name: string;
        farm_name: string;
        crop: string | null;
        area_acres: number;
        centroid_lon: number;
        centroid_lat: number;
        bbox_west: number;
        bbox_south: number;
        bbox_east: number;
        bbox_north: number;
        geojson: string;
      }>(
        `SELECT fd.id, fd.name, fm.name AS farm_name, fd.crop, fd.area_acres,
                fd.centroid_lon, fd.centroid_lat, fd.bbox_west, fd.bbox_south, fd.bbox_east, fd.bbox_north,
                ST_AsGeoJSON(fd.geom) AS geojson
         FROM fm_maps.fields fd
         JOIN fm_maps.farms fm ON fm.id = fd.farm_id
         WHERE fd.account_id = $1 AND fd.tenant_id = $2
           AND (LOWER(fd.name) LIKE $3 OR LOWER(fm.name) LIKE $3 OR LOWER(COALESCE(fd.crop, '')) LIKE $3)
         LIMIT 5`,
        [account.id, account.tenantId, `%${ql}%`]
      );
      for (const f of fieldMatches.rows) {
        results.push({
          id: `field:${f.id}`,
          kind: "saved_field",
          label: `${f.name} (${f.farm_name})`,
          subtitle: `${f.area_acres.toFixed(2)} ac${f.crop ? ` · ${f.crop}` : ""} · Saved field`,
          center: [f.centroid_lon, f.centroid_lat],
          bbox: [f.bbox_west, f.bbox_south, f.bbox_east, f.bbox_north],
          geojson: JSON.parse(f.geojson) as SearchPlaceResult["geojson"],
          fieldId: f.id,
          source: "PostGIS Saved Field",
          inAgriculturalCoverage: isInsideAndhraPradesh(f.centroid_lon, f.centroid_lat),
        });
      }
    }
  } catch {
    // Non-fatal if DB is unreachable during anonymous geo search.
  }

  // ?suggest=1 while typing (Photon, biased to the map's centre); a plain search on Enter (Nominatim, with outlines)
  const lat = Number(searchParams.get("lat"));
  const lon = Number(searchParams.get("lon"));
  const near: [number, number] | null = Number.isFinite(lat) && Number.isFinite(lon) && searchParams.has("lat") ? [lon, lat] : null;
  const geoResults = searchParams.get("suggest") === "1" ? await suggestLocations(q, near) : await searchLocations(q);
  results.push(...geoResults);

  return NextResponse.json(
    {
      results,
      emptyReason:
        results.length === 0 ? `No matching location, district, coordinate, or saved field found for "${q}".` : undefined,
    },
    { headers: { "cache-control": "no-store" } }
  );
}
