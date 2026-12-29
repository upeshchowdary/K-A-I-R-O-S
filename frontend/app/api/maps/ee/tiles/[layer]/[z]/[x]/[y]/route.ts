import { NextResponse } from "next/server";
import { SOUTH } from "@/lib/maps/latest";
import { refused } from "@/lib/server-guard";
import { EE_DATED_LAYERS, EE_LAYERS, fetchEeTile, type EeLayer } from "@/lib/maps/server/earthengine";

export const runtime = "nodejs";

/** The map draws the south of India at zoom 7 to 14. Every other tile would only spend the free allowance. */
const MOST_ZOOM = 15;
const inSouth = (z: number, x: number, y: number) => {
  const n = 2 ** z, lon = (v: number) => (v / n) * 360 - 180, lat = (v: number) => (Math.atan(Math.sinh(Math.PI * (1 - (2 * v) / n))) * 180) / Math.PI;
  return lon(x + 1) > SOUTH.west && lon(x) < SOUTH.east && lat(y) > SOUTH.south && lat(y + 1) < SOUTH.north;
};
/** one clear dot: the map reads it as "no data here", not as a failure */
const NOTHING = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAAC0lEQVR4nGNgAAIAAAUAAXpeqz8AAAAASUVORK5CYII=", "base64");

type Params = { layer: string; z: string; x: string; y: string };

export async function GET(req: Request, ctx: { params: Promise<Params> }) {
  // a screen of one view is about forty squares; one village may share one address on the mobile network
  const no = refused(req, "squares", 900);
  if (no) return no;
  const { layer, z: zs, x: xs, y: ys } = await ctx.params;
  if (!EE_LAYERS.has(layer as EeLayer)) {
    return NextResponse.json({ error: "Unknown layer" }, { status: 404 });
  }
  const z = Number(zs);
  const x = Number(xs);
  const y = Number(ys.replace(/\.png$/, ""));
  const max = 2 ** z;
  if (![z, x, y].every(Number.isInteger) || z < 0 || z > MOST_ZOOM || x < 0 || y < 0 || x >= max || y >= max) {
    return NextResponse.json({ error: "Invalid tile" }, { status: 400 });
  }

  const dated = EE_DATED_LAYERS.has(layer as EeLayer);
  const date = new URL(req.url).searchParams.get("date") ?? "";
  if (dated && (!/^\d{4}-\d{2}-\d{2}$/.test(date) || Number.isNaN(Date.parse(date)))) {
    return NextResponse.json({ error: "Valid YYYY-MM-DD date required" }, { status: 400 });
  }
  if (dated && (Date.parse(date) > Date.now() + 86_400_000 || Date.parse(date) < Date.now() - 400 * 86_400_000)) {
    return NextResponse.json({ error: "Only the last year is drawn" }, { status: 400 });
  }
  if (!inSouth(z, x, y)) return new Response(new Uint8Array(NOTHING), { headers: { "Content-Type": "image/png", "Cache-Control": "public, max-age=86400, s-maxage=604800" } });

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
          ? "public, max-age=1800, s-maxage=1800"
          : "public, max-age=86400, s-maxage=604800",
      },
    });
  } catch (err) {
    const msg = err instanceof Error ? err.message : "Earth Engine tile failed";
    console.warn("earth engine:", msg); // it may name the project or the key file: for the owner, not for the visitor
    return NextResponse.json({ error: "The crop map is not available now." }, { status: /not configured/i.test(msg) ? 503 : 502 });
  }
}
