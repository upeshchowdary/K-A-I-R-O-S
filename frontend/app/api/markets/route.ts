import { marketDay, marketReport } from "@/lib/market-report";
import { latestMarketReport, readMarketDay } from "@/lib/market-report-server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
/** Shared for five minutes; an older one is shown for half an hour more while a new one is fetched. An empty answer is never kept. */
const KEEP = "public, max-age=0, s-maxage=300, stale-while-revalidate=1800";
/** A newer reading is on its way: the next visitor should not wait five minutes for it. */
const SOON = "public, max-age=0, s-maxage=20, stale-while-revalidate=1800";
export async function GET(request: Request) {
  const day = new URL(request.url).searchParams.get("day") ?? marketDay();
  if (day === "latest") {
    try {
      const report = await latestMarketReport();
      return Response.json(report, { headers: { "Cache-Control": !report.rows.length ? "no-store" : report.older ? SOON : KEEP } });
    } catch {
      return Response.json({ error: "No recent report could be retrieved." }, { status: 503, headers: { "Cache-Control": "no-store" } });
    }
  }
  if (!marketReport.shape.day.safeParse(day).success || day < marketDay(35) || day > marketDay()) {
    return Response.json({ error: "Choose a date within the last 36 market calendar days." }, { status: 400 });
  }
  try {
    return Response.json(await readMarketDay(day), { headers: { "Cache-Control": "no-store" } });
  } catch {
    return Response.json({ error: "Market report temporarily unavailable." }, {
      status: 503, headers: { "Retry-After": "6", "Cache-Control": "no-store" },
    });
  }
}
