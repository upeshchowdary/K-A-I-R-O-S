import { NextResponse } from "next/server";
import { z } from "zod";
import { ensureMapSchema } from "@/lib/maps/server/db";
import { createSessionForAccount, SESSION_COOKIE, verifyPassword } from "@/lib/maps/server/auth";

export const runtime = "nodejs";

const LoginSchema = z.object({
  email: z.string().email().optional(),
  password: z.string().min(4).optional(),
  demoRole: z.enum(["primary", "tester"]).optional(),
});

export async function POST(req: Request) {
  try {
    const parsed = LoginSchema.safeParse(await req.json().catch(() => null));
    if (!parsed.success) {
      return NextResponse.json({ error: "Provide email and password or select a demo account." }, { status: 400 });
    }

    const pool = await ensureMapSchema();
    let email = parsed.data.email?.trim().toLowerCase() ?? "";
    let password = parsed.data.password ?? "";

    if (parsed.data.demoRole === "primary") {
      email = "farmer@kothapalli.demo";
      password = "kothapalli-demo-2026";
    } else if (parsed.data.demoRole === "tester") {
      email = "tester@farmmargin.local";
      password = "test-farmer-2026";
    }

    if (!email || !password) {
      return NextResponse.json({ error: "Email and password are required." }, { status: 400 });
    }

    const res = await pool.query<{
      id: string;
      email: string;
      name: string;
      tenant_id: string;
      password_hash: string;
      password_salt: string;
      consent_location: boolean;
      consent_analytics: boolean;
    }>(
      `SELECT id, email, name, tenant_id, password_hash, password_salt, consent_location, consent_analytics
       FROM fm_maps.accounts WHERE email = $1`,
      [email]
    );
    const acc = res.rows[0];
    if (!acc || !verifyPassword(password, acc.password_hash, acc.password_salt)) {
      return NextResponse.json({ error: "Invalid email or password." }, { status: 401 });
    }

    const { rawToken, expiresAt } = await createSessionForAccount(acc.id);
    const response = NextResponse.json(
      {
        authenticated: true,
        account: {
          id: acc.id,
          email: acc.email,
          name: acc.name,
          tenantId: acc.tenant_id,
          consentLocation: acc.consent_location,
          consentAnalytics: acc.consent_analytics,
          expiresAt,
        },
      },
      { headers: { "cache-control": "no-store" } }
    );
    response.cookies.set(SESSION_COOKIE, rawToken, {
      httpOnly: true,
      sameSite: "lax",
      path: "/",
      expires: new Date(expiresAt),
    });
    return response;
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Authentication service unavailable" },
      { status: 503 }
    );
  }
}
