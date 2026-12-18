import { NextResponse } from "next/server";
import { renderCdseOverlay, type RenderIndex } from "@/lib/maps/server/satellite";

export const runtime = "nodejs";

const VALID_INDICES = new Set<RenderIndex>([
  "true_colour",
  "false_colour",
  "ndvi",
  "evi",
  "ndmi",
  "ndre",
  "savi",
  "cloud",
  "radar",
]);

export async function GET(req: Request) {
  const { searchParams } = new URL(req.url);
  const rawBox = (searchParams.get("bbox") ?? "").split(",").map(Number);
  const date = searchParams.get("date") ?? "";
  const rawIdx = (searchParams.get("index") ?? "ndvi") as RenderIndex;

  if (rawBox.length !== 4 || rawBox.some((n) => !Number.isFinite(n))) {
    return NextResponse.json({ error: "Valid bbox=w,s,e,n required" }, { status: 400 });
  }
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) {
    return NextResponse.json({ error: "Valid YYYY-MM-DD date required" }, { status: 400 });
  }
  if (!VALID_INDICES.has(rawIdx)) {
    return NextResponse.json({ error: `Unsupported spectral index "${rawIdx}"` }, { status: 400 });
  }

  try {
    const rendered = await renderCdseOverlay(rawBox as [number, number, number, number], date, rawIdx);
    if (rendered.status !== 200 || !rendered.body) {
      return NextResponse.json({ error: rendered.error ?? "Failed to render imagery" }, { status: rendered.status });
    }
    return new Response(new Uint8Array(rendered.body), {
      status: 200,
      headers: {
        "Content-Type": rendered.contentType ?? "image/png",
        "Cache-Control": "private, max-age=1800",
      },
    });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Satellite render failed" },
      { status: 502 }
    );
  }
}
