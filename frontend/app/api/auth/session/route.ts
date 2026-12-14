import { NextResponse } from "next/server";
import { z } from "zod";
import { ensureMapSchema } from "@/lib/maps/server/db";
import { getAuthenticatedAccount } from "@/lib/maps/server/auth";

export const runtime = "nodejs";

export async function GET(req: Request) {
  try {
    const account = await getAuthenticatedAccount(req);
    return NextResponse.json(
      {
        authenticated: Boolean(account),
        account,
      },
      { headers: { "cache-control": "no-store" } }
    );
  } catch (err) {
    return NextResponse.json(
      {
        authenticated: false,
        account: null,
        error: err instanceof Error ? err.message : "Database unavailable",
      },
      { status: 503 }
    );
  }
}

const ConsentPatchSchema = z.object({
  consentLocation: z.boolean().optional(),
  consentAnalytics: z.boolean().optional(),
});

export async function PATCH(req: Request) {
  try {
    const account = await getAuthenticatedAccount(req);
    if (!account) {
      return NextResponse.json({ error: "Authentication required" }, { status: 401 });
    }
    const parsed = ConsentPatchSchema.safeParse(await req.json().catch(() => null));
    if (!parsed.success) {
      return NextResponse.json({ error: "Invalid consent payload" }, { status: 400 });
    }
    const pool = await ensureMapSchema();
    const res = await pool.query<{ consent_location: boolean; consent_analytics: boolean }>(
      `UPDATE fm_maps.accounts
       SET consent_location = COALESCE($1, consent_location),
           consent_analytics = COALESCE($2, consent_analytics)
       WHERE id = $3
       RETURNING consent_location, consent_analytics`,
      [parsed.data.consentLocation ?? null, parsed.data.consentAnalytics ?? null, account.id]
    );
    const updated = res.rows[0];
    return NextResponse.json({
      authenticated: true,
      account: {
        ...account,
        consentLocation: updated?.consent_location ?? account.consentLocation,
        consentAnalytics: updated?.consent_analytics ?? account.consentAnalytics,
      },
    });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Failed to update consent" },
      { status: 500 }
    );
  }
}
