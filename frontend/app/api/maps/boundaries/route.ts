import { NextResponse } from "next/server";
import {
  fetchIndiaDistrictBoundaries,
  fetchIndiaStateBoundaries,
  fetchOverpassFeatures,
} from "@/lib/maps/server/geo";

export const runtime = "nodejs";

export async function GET(req: Request) {
  const { searchParams } = new URL(req.url);
  const kind = searchParams.get("kind") ?? "states";

  if (kind === "states") {
    const data = await fetchIndiaStateBoundaries();
    return NextResponse.json(data, { headers: { "cache-control": "public, max-age=3600" } });
  }
  if (kind === "districts") {
    const data = await fetchIndiaDistrictBoundaries();
    return NextResponse.json(data, { headers: { "cache-control": "public, max-age=3600" } });
  }

  if (kind === "water" || kind === "farmland") {
    const rawBox = (searchParams.get("bbox") ?? "").split(",").map(Number);
    if (rawBox.length !== 4 || rawBox.some((n) => !Number.isFinite(n))) {
      return NextResponse.json({ error: "bbox=w,s,e,n required for vector features." }, { status: 400 });
    }
    const data = await fetchOverpassFeatures(rawBox as [number, number, number, number], kind);
    return NextResponse.json(data, { headers: { "cache-control": "no-store" } });
  }

  return NextResponse.json({ error: `Unsupported boundary kind "${kind}"` }, { status: 400 });
}
