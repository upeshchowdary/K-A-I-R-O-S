import { cached } from "@/lib/maps/server/cache";
import { backendOrigin } from "@/lib/server/backend";
import { kept, later } from "@/lib/server/keep";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const SHARED = 4 * 60; // seconds one ping counts for everybody

/** Wakes the sleeping backend and answers at once. The address comes from the environment only; nothing of the request is passed on. */
export async function POST(request: Request) {
  if (request.headers.get("sec-fetch-site") === "cross-site") return new Response(null, { status: 403 });
  const base = backendOrigin();
  // a ping that fails is not kept, so the next visitor tries again
  if (base) later(cached("wake", SHARED * 1000, () => kept("wake:v1", SHARED, async () => {
    const res = await fetch(`${base}/api/v1/health/live`, { cache: "no-store", redirect: "error", signal: AbortSignal.timeout(80_000) });
    if (!res.ok) throw new Error(`The backend answered ${res.status}`);
    return Date.now();
  })));
  return new Response(null, { status: 204, headers: { "Cache-Control": "no-store" } });
}
