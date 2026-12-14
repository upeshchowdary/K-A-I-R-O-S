import { randomUUID } from "node:crypto";
import { NextResponse } from "next/server";
import { z } from "zod";
import { ensureMapSchema, hashPassword } from "@/lib/maps/server/db";
import { createSessionForAccount, SESSION_COOKIE } from "@/lib/maps/server/auth";

export const runtime = "nodejs";

const RegisterSchema = z.object({
  email: z.string().email().max(140),
  name: z.string().trim().min(2).max(100),
  password: z.string().min(6).max(120),
  farmName: z.string().trim().min(2).max(100).optional(),
});

export async function POST(req: Request) {
  try {
    const parsed = RegisterSchema.safeParse(await req.json().catch(() => null));
    if (!parsed.success) {
      return NextResponse.json({ error: "Invalid registration fields (password min 6 chars)." }, { status: 400 });
    }

    const pool = await ensureMapSchema();
    const email = parsed.data.email.trim().toLowerCase();
    const existing = await pool.query(`SELECT 1 FROM fm_maps.accounts WHERE email = $1`, [email]);
    if (existing.rowCount && existing.rowCount > 0) {
      return NextResponse.json({ error: "An account with this email already exists." }, { status: 409 });
    }

    const accountId = randomUUID();
    const tenantId = randomUUID();
    const farmId = randomUUID();
    const { hash, salt } = hashPassword(parsed.data.password);

    const client = await pool.connect();
    try {
      await client.query("BEGIN");
      await client.query(
        `INSERT INTO fm_maps.accounts (id, email, name, tenant_id, password_hash, password_salt, consent_location, consent_analytics)
         VALUES ($1, $2, $3, $4, $5, $6, FALSE, TRUE)`,
        [accountId, email, parsed.data.name, tenantId, hash, salt]
      );
      await client.query(
        `INSERT INTO fm_maps.farms (id, account_id, tenant_id, name) VALUES ($1, $2, $3, $4)`,
        [farmId, accountId, tenantId, parsed.data.farmName ?? `${parsed.data.name}'s Farm`]
      );
      await client.query("COMMIT");
    } catch (err) {
      await client.query("ROLLBACK");
      throw err;
    } finally {
      client.release();
    }

    const { rawToken, expiresAt } = await createSessionForAccount(accountId);
    const response = NextResponse.json(
      {
        authenticated: true,
        account: {
          id: accountId,
          email,
          name: parsed.data.name,
          tenantId,
          consentLocation: false,
          consentAnalytics: true,
          expiresAt,
        },
      },
      { status: 201 }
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
      { error: err instanceof Error ? err.message : "Failed to register account" },
      { status: 500 }
    );
  }
}
