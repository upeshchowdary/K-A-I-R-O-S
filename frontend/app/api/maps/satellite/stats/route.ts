import { NextResponse } from "next/server";
import { z } from "zod";
import { refused } from "@/lib/server-guard";
import { validateFieldPolygon } from "@/lib/maps/geometry";
import { computeFieldVegetationStats } from "@/lib/maps/server/satellite";

export const runtime = "nodejs";

const StatsReqSchema = z.object({
  ring: z.array(z.tuple([z.number(), z.number()])).min(3).max(400),
  days: z.number().int().min(10).max(180).optional(),
});

export async function POST(req: Request) {
  const no = refused(req, "stats", 12);
  if (no) return no;
  const parsed = StatsReqSchema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid field polygon ring" }, { status: 400 });
  }
  const validation = validateFieldPolygon(parsed.data.ring);
  if (!validation.valid) {
    return NextResponse.json({ error: validation.reason ?? "Invalid polygon" }, { status: 422 });
  }

  const result = await computeFieldVegetationStats(validation.closedRing, parsed.data.days ?? 75);
  return NextResponse.json(result, { headers: { "cache-control": "no-store" } });
}
