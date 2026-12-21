import { NextResponse } from "next/server";
import { EE_DATED_LAYERS, EE_LAYERS, fetchEeTile, type EeLayer } from "@/lib/maps/server/earthengine";

export const runtime = "nodejs";

type Params = { layer: string; z: string; x: string; y: string };

export async function GET(req: Request, ctx: { params: Promise<Params> }) {
  const { layer, z: zs, x: xs, y: ys } = await ctx.params;
  if (!EE_LAYERS.has(layer as EeLayer)) {
    return NextResponse.json({ error: "Unknown layer" }, { status: 404 });
  }
  const z = Number(zs);
  const x = Number(xs);
  const y = Number(ys.replace(/\.png$/, ""));
  const max = 2 ** z;
  if (![z, x, y].every(Number.isInteger) || z < 0 || z > 18 || x < 0 || y < 0 || x >= max || y >= max) {
    return NextResponse.json({ error: "Invalid tile" }, { status: 400 });
  }

  const dated = EE_DATED_LAYERS.has(layer as EeLayer);
  const date = new URL(req.url).searchParams.get("date") ?? "";
  if (dated && (!/^\d{4}-\d{2}-\d{2}$/.test(date) || Number.isNaN(Date.parse(date)))) {
    return NextResponse.json({ error: "Valid YYYY-MM-DD date required" }, { status: 400 });
  }

  try {
    const tile = await fetchEeTile(layer as EeLayer, dated ? date : "", z, x, y);
    if (tile.status !== 200 || !tile.body) {
      return NextResponse.json({ error: tile.error ?? "Tile unavailable" }, { status: tile.status });
    }
    return new Response(new Uint8Array(tile.body), {
      status: 200,
      headers: {
        "Content-Type": tile.contentType ?? "image/png",
        // Past dates and static layers do not change; today's mosaic can still gain a pass.
        "Cache-Control": dated && date >= new Date(Date.now() - 2 * 86_400_000).toISOString().slice(0, 10)
          ? "private, max-age=1800"
          : "private, max-age=86400",
      },
    });
  } catch (err) {
    const msg = err instanceof Error ? err.message : "Earth Engine tile failed";
    return NextResponse.json({ error: msg }, { status: /not configured/i.test(msg) ? 503 : 502 });
  }
}
