import { mandiSeries, priceOutlook, ready } from "@/lib/forecast/server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const ID = /^[a-z0-9][a-z0-9.-]{0,127}$/i;

/** ?market=IN-AP.mkt.guntur-apmc&crop=dry-chillies&variety=...&grade=... (variety and grade may be left out).
 *  Only ?market=... lists the price series that mandi reported lately. */
export async function GET(request: Request) {
  const q = new URL(request.url).searchParams;
  const [market, crop, variety, grade] = ["market", "crop", "variety", "grade"].map((k) => q.get(k) || null);
  if (!market || [market, crop, variety, grade].some((v) => v && !ID.test(v))) {
    return Response.json({ error: "Name one mandi." }, { status: 400 });
  }
  try {
    await ready();
    if (!crop) return Response.json(mandiSeries(market), { headers: { "Cache-Control": "no-store" } });
    return Response.json(priceOutlook({ market, crop, variety: variety ?? null, grade: grade ?? null }), { headers: { "Cache-Control": "no-store" } });
  } catch {
    return Response.json({ error: "The price outlook could not be read." }, { status: 503, headers: { "Cache-Control": "no-store" } });
  }
}
