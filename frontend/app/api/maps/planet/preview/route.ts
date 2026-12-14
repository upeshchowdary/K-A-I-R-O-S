import { NextResponse } from "next/server";
import { fetchPlanetPreviewPng } from "@/lib/maps/server/planet";

export const runtime = "nodejs";

export async function GET(req: Request) {
  const { searchParams } = new URL(req.url);
  const itemType = searchParams.get("itemType") ?? "PSScene";
  const itemId = searchParams.get("itemId") ?? "";
  if (!itemId) {
    return NextResponse.json({ error: "itemId required" }, { status: 400 });
  }
  const res = await fetchPlanetPreviewPng(itemType, itemId);
  if (res.status !== 200 || !res.body) {
    return NextResponse.json({ error: `Planet preview unavailable (${res.status})` }, { status: res.status });
  }
  return new Response(res.body, {
    status: 200,
    headers: {
      "Content-Type": res.contentType ?? "image/png",
      "Cache-Control": "private, max-age=1800",
    },
  });
}
