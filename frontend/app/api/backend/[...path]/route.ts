import { NextResponse, type NextRequest } from "next/server";

const UPSTREAM = process.env.FARMMARGIN_API_URL || process.env.NEXT_PUBLIC_API_BASE_URL || "http://127.0.0.1:8000";

async function handle(req: NextRequest, context: { params: Promise<{ path: string[] }> }) {
  const { path } = await context.params;
  const target = `${UPSTREAM}/api/v1/${path.map(encodeURIComponent).join("/")}${req.nextUrl.search}`;
  const ctrl = new AbortController();
  const to = setTimeout(() => ctrl.abort(), 1800);
  try {
    const body = req.method === "GET" || req.method === "HEAD" ? undefined : await req.text();
    const res = await fetch(target, {
      method: req.method,
      headers: {
        Accept: "application/json",
        ...(req.headers.get("content-type") ? { "Content-Type": req.headers.get("content-type")! } : {}),
        ...(req.headers.get("idempotency-key") ? { "Idempotency-Key": req.headers.get("idempotency-key")! } : {}),
      },
      body,
      signal: ctrl.signal,
    });
    const text = await res.text();
    const data = text ? JSON.parse(text) : null;
    return NextResponse.json({ ok: res.ok, connected: true, status: res.status, data }, { status: 200 });
  } catch {
    return NextResponse.json({ ok: false, connected: false, status: 503, data: null, error: "Backend offline" }, { status: 200 });
  } finally {
    clearTimeout(to);
  }
}

export const GET = handle;
export const POST = handle;
