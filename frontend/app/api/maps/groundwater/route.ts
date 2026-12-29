import { NextResponse } from "next/server";
import { refused } from "@/lib/server-guard";
import { fetchGroundwaterStations } from "@/lib/maps/server/environment";

import { pointOf } from "@/lib/maps/server/point";

export const runtime = "nodejs";

export async function GET(req: Request) {
  const no = refused(req, "groundwater", 30);
  if (no) return no;
  const { searchParams } = new URL(req.url);
  const [lon, lat] = pointOf(searchParams);
  const state = searchParams.get("state") ?? undefined;
  const district = searchParams.get("district") ?? undefined;

  if (lon === undefined || lat === undefined) {
    return NextResponse.json({ error: "Valid lon and lat coordinates required" }, { status: 400 });
  }

  const data = await fetchGroundwaterStations({ lon, lat, state, district });
  return NextResponse.json(data, { headers: { "cache-control": data.stations.length ? "public, max-age=0, s-maxage=21600" : "no-store" } });
}
