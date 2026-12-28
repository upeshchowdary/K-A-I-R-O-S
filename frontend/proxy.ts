import { NextResponse, type NextRequest } from "next/server";
import { DEMO } from "@/lib/auth/demo";

/**
 * The farm pages open only after signing in, or with the demo pass from the sign-in page (owner, 2026-12-28). This looks only whether the browser carries a
 * session, so the pages stay the same for everybody and can be kept near the visitor; they hold no account's data. Whether the session is still
 * good is asked by inside/desk/Account.tsx, and any route that gives out somebody's own data must ask for itself (lib/auth/server.ts).
 */
export function proxy(req: NextRequest) {
  if (req.cookies.has("kairos.session_token") || req.cookies.has("__Secure-kairos.session_token") || req.cookies.get(DEMO)?.value === "1") return NextResponse.next();
  const to = req.nextUrl.clone(); to.pathname = "/sign-in"; to.search = `?to=${encodeURIComponent(req.nextUrl.pathname)}`;
  const res = NextResponse.redirect(to); res.headers.set("cache-control", "no-store"); return res;
}
export const config = { matcher: ["/app/:path*"] };
