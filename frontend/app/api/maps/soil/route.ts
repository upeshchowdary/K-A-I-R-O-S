import { NextResponse } from "next/server";
import { refused } from "@/lib/server-guard";
import { fetchSoilProfile } from "@/lib/maps/server/environment";

import { pointOf } from "@/lib/maps/server/point";

export const runtime = "nodejs";

export async function GET(req: Request) {
  const no = refused(req, "soil", 60);
  if (no) return no;
  const { searchParams } = new URL(req.url);
  const [lon, lat] = pointOf(searchParams);
  if (lon === undefined || lat === undefined) {
    return NextResponse.json({ error: "Valid lon and lat coordinates required" }, { status: 400 });
  }

  const profile = await fetchSoilProfile(lon, lat);
  return NextResponse.json(profile, { headers: { "cache-control": profile.textureClass || profile.phWater !== null ? "public, max-age=0, s-maxage=21600" : "no-store" } });
}
