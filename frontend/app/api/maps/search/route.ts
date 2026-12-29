import { NextResponse } from "next/server";
import { refused } from "@/lib/server-guard";
import { searchLocations, suggestLocations } from "@/lib/maps/server/geo";
import type { SearchPlaceResult } from "@/lib/maps/types";

export const runtime = "nodejs";

/** No village has a longer name; more would only be passed on to the free search services. */
const LONGEST = 120;

export async function GET(req: Request) {
  const no = refused(req, "search", 240);
  if (no) return no;
  const { searchParams } = new URL(req.url);
  const q = (searchParams.get("q") ?? "").trim().slice(0, LONGEST);
  if (q.length < 2) {
    return NextResponse.json({ results: [], message: "Enter at least 2 characters to search." });
  }

  const results: SearchPlaceResult[] = [];

  // ?suggest=1 while typing (Photon, biased to the map's centre); a plain search on Enter (Nominatim, with outlines)
  const lat = Number(searchParams.get("lat"));
  const lon = Number(searchParams.get("lon"));
  const near: [number, number] | null = Number.isFinite(lat) && Number.isFinite(lon) && searchParams.has("lat") ? [lon, lat] : null;
  const geoResults = await (searchParams.get("suggest") === "1" ? suggestLocations(q, near) : searchLocations(q)).catch(() => null);
  if (!geoResults) return NextResponse.json({ error: "Search did not answer" }, { status: 502, headers: { "cache-control": "no-store" } });
  results.push(...geoResults);

  return NextResponse.json(
    {
      results,
      emptyReason:
        results.length === 0 ? `No matching location, district, or coordinate found for "${q}".` : undefined,
    },
    // a place stays where it is; an empty answer may be a service that was busy
    { headers: { "cache-control": results.length ? "public, max-age=0, s-maxage=86400" : "no-store" } }
  );
}
