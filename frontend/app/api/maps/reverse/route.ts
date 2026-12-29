import { NextResponse } from "next/server";
import { districtNameAt } from "@/lib/maps/district";
import { cached } from "@/lib/maps/server/cache";
import { pointOf } from "@/lib/maps/server/point";

import { refused } from "@/lib/server-guard";

export const runtime = "nodejs";

// Nominatim's usage policy allows one request per second.
let nextSlot = 0;
/** Whoever would wait longer than this gets the district alone, at once. */
const LONGEST_WAIT = 6000;
const takeTurn = async () => {
  const wait = Math.max(0, nextSlot - Date.now());
  if (wait > LONGEST_WAIT) throw new Error("Too many waiting");
  nextSlot = Date.now() + wait + 1100;
  if (wait) await new Promise((r) => setTimeout(r, wait));
};

export interface PlaceAt {
  village: string | null;
  mandal: string | null;
  district: string | null;
  state: string | null;
}

/** Names the point: village and mandal from OpenStreetMap, AP district from the real outline. */
export async function GET(req: Request) {
  const no = refused(req, "place", 60);
  if (no) return no;
  const { searchParams } = new URL(req.url);
  // about a hundred metres: close enough for a village, and neighbours share one question
  const [x, y] = pointOf(searchParams);
  if (x === undefined || y === undefined) return NextResponse.json({ error: "Valid lat and lon required" }, { status: 400 });
  const lat = Math.round(y * 1000) / 1000, lon = Math.round(x * 1000) / 1000;
  const apDistrict = districtNameAt(lon, lat);
  let address: Record<string, string> = {};
  try {
    address = await cached(`place:${lon.toFixed(4)},${lat.toFixed(4)}`, 6 * 3600_000, async () => {
      await takeTurn();
      const res = await fetch(`https://nominatim.openstreetmap.org/reverse?lat=${lat}&lon=${lon}&format=jsonv2&zoom=14&addressdetails=1`, {
        headers: { "User-Agent": "KairosMaps/1.0", "Accept-Language": "en" },
        signal: AbortSignal.timeout(7000),
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      return ((await res.json()) as { address?: Record<string, string> }).address ?? {};
    });
  } catch {
    // Name lookup is best-effort; coordinates and district still show.
  }
  const place: PlaceAt = {
    village: address.village ?? address.hamlet ?? address.town ?? address.suburb ?? address.city ?? null,
    mandal: address.county?.replace(/\s+mandal$/i, "") ?? null,
    district: apDistrict ?? address.state_district?.replace(/\s+district$/i, "") ?? null,
    state: apDistrict ? "Andhra Pradesh" : address.state ?? null,
  };
  return NextResponse.json(place, { headers: { "cache-control": place.village ? "public, max-age=86400, s-maxage=604800" : "no-store" } });
}
