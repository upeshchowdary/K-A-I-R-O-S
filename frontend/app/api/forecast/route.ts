import { mandiSeries, priceOutlook, ready } from "@/lib/forecast/server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** The outlook is worked out from files that change with a deploy, and a deploy empties the shared cache. */
const KEEP = "public, max-age=0, s-maxage=3600, stale-while-revalidate=86400";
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
    if (!crop) return Response.json(mandiSeries(market), { headers: { "Cache-Control": KEEP } });
    return Response.json(priceOutlook({ market, crop, variety: variety ?? null, grade: grade ?? null }), { headers: { "Cache-Control": KEEP } });
  } catch {
    return Response.json({ error: "The price outlook could not be read." }, { status: 503, headers: { "Cache-Control": "no-store" } });
  }
}
