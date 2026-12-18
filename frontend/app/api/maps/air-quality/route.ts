import { NextResponse } from "next/server";
import { fetchAirQuality } from "@/lib/maps/server/environment";

export const runtime = "nodejs";

export async function GET(req: Request) {
  const { searchParams } = new URL(req.url);
  const lon = Number(searchParams.get("lon") ?? "80.648");
  const lat = Number(searchParams.get("lat") ?? "16.506");
  if (!Number.isFinite(lon) || !Number.isFinite(lat)) {
    return NextResponse.json({ error: "Valid lon and lat coordinates required" }, { status: 400 });
  }

  const data = await fetchAirQuality(lon, lat);
  return NextResponse.json(data, { headers: { "cache-control": "no-store" } });
}
