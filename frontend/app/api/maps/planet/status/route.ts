import { NextResponse } from "next/server";
import { getPlanetStatus } from "@/lib/maps/server/planet";

export const runtime = "nodejs";

export async function GET() {
  const status = await getPlanetStatus();
  return NextResponse.json(status, { headers: { "cache-control": "no-store" } });
}
