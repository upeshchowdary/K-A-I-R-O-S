import { NextResponse } from "next/server";
import { refused } from "@/lib/server-guard";
import { searchSatelliteCatalog } from "@/lib/maps/server/satellite";
import type { SatelliteProviderId } from "@/lib/maps/types";

export const runtime = "nodejs";

const PROVIDERS = new Set<SatelliteProviderId>(["auto", "earthengine", "planet", "sentinel2", "sentinel1", "landsat", "esri"]);

export async function GET(req: Request) {
  const no = refused(req, "scenes", 40);
  if (no) return no;
  const { searchParams } = new URL(req.url);
  const rawBox = (searchParams.get("bbox") ?? "80.52,16.40,80.72,16.56").split(",").map(Number);
  if (rawBox.length !== 4 || rawBox.some((n) => !Number.isFinite(n))) {
    return NextResponse.json({ error: "Invalid bbox parameter" }, { status: 400 });
  }
  const providerRaw = (searchParams.get("provider") ?? "auto") as SatelliteProviderId;
  const provider: SatelliteProviderId = PROVIDERS.has(providerRaw) ? providerRaw : "auto";
  const maxCloud = Math.min(100, Math.max(5, Number(searchParams.get("maxCloud") ?? "60") || 60));

  const catalog = await searchSatelliteCatalog(rawBox as [number, number, number, number], provider, maxCloud);
  return NextResponse.json(catalog, { headers: { "cache-control": "no-store" } });
}
