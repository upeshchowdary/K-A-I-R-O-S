import { NextResponse } from "next/server";
import { getEarthEngineStatus } from "@/lib/maps/server/earthengine";

export const runtime = "nodejs";

export async function GET() {
  const status = await getEarthEngineStatus();
  return NextResponse.json(status, { headers: { "cache-control": "no-store" } });
}
