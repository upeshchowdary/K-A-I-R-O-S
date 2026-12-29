import { NextResponse } from "next/server";
import { readMapEnv } from "@/lib/maps/server/env";
import { refused } from "@/lib/server-guard";

export const runtime = "nodejs";

export interface WorldAt { /** the first address of Google's photorealistic 3D world, with the key Cesium ion lends for it */ root: string }

/** Google Photorealistic 3D Tiles, as Cesium ion numbers it. */
const ASSET = "https://api.cesium.com/v1/assets/2275207/endpoint";
const GOOGLE = "https://tile.googleapis.com";
const no = (error: string, status: number) => NextResponse.json({ error }, { status, headers: { "cache-control": "no-store" } });

/**
 * Opens the 3D world for one visit to Maps. The Cesium token stays here; the browser gets only the address it opens.
 * Each answer is one of the account's monthly openings, so it is asked for when 3D is pressed and never before,
 * and it is not kept for other people: Google and Cesium count each visit.
 */
export async function GET(req: Request) {
  const stop = refused(req, "world", 12);
  if (stop) return stop;
  const token = readMapEnv("CESIUM_ION_TOKEN");
  if (!token) return no("not_configured", 503);
  try {
    const res = await fetch(ASSET, { headers: { Authorization: `Bearer ${token}` }, cache: "no-store", signal: AbortSignal.timeout(8000) });
    if (!res.ok) {
      console.warn(`Cesium ion did not open the 3D world (${res.status}). ${res.status === 401 ? "The token is wrong or was deleted." : res.status === 404 ? "The token may not read asset 2275207: add Google Photorealistic 3D Tiles to the account." : ""}`);
      return no("refused", 502);
    }
    const root = ((await res.json()) as { options?: { url?: string } }).options?.url ?? "";
    if (!URL.canParse(root) || new URL(root).origin !== GOOGLE) return no("unexpected", 502);
    return NextResponse.json({ root } satisfies WorldAt, { headers: { "cache-control": "no-store" } });
  } catch {
    return no("unavailable", 502);
  }
}
