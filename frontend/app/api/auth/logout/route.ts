import { NextResponse } from "next/server";
import { revokeCurrentSession, SESSION_COOKIE } from "@/lib/maps/server/auth";

export const runtime = "nodejs";

export async function POST() {
  try {
    await revokeCurrentSession();
  } catch {
    // Still clear client session cookie if DB is restarting.
  }
  const res = NextResponse.json({ authenticated: false });
  res.cookies.delete(SESSION_COOKIE);
  return res;
}
