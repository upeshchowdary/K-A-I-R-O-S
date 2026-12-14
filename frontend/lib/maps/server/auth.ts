import { createHash, randomBytes, timingSafeEqual } from "node:crypto";
import { cookies } from "next/headers";
import type { SessionAccount } from "../types";
import { ensureMapSchema, hashPassword } from "./db";

export const SESSION_COOKIE = "fm_session";
const SESSION_DAYS = 7;

export function sha256Hex(raw: string): string {
  return createHash("sha256").update(raw).digest("hex");
}

export function verifyPassword(password: string, storedHash: string, salt: string): boolean {
  const candidate = hashPassword(password, salt).hash;
  const a = Buffer.from(candidate, "hex");
  const b = Buffer.from(storedHash, "hex");
  return a.length === b.length && timingSafeEqual(a, b);
}

export async function createSessionForAccount(accountId: string): Promise<{ rawToken: string; expiresAt: string }> {
  const pool = await ensureMapSchema();
  const rawToken = randomBytes(32).toString("hex");
  const tokenHash = sha256Hex(rawToken);
  const expiresAt = new Date(Date.now() + SESSION_DAYS * 86_400_000).toISOString();
  await pool.query(
    `INSERT INTO fm_maps.sessions (token_hash, account_id, expires_at) VALUES ($1, $2, $3)`,
    [tokenHash, accountId, expiresAt]
  );
  return { rawToken, expiresAt };
}

export async function getAuthenticatedAccount(req?: Request): Promise<SessionAccount | null> {
  let rawToken = "";
  if (req) {
    const authHeader = req.headers.get("authorization");
    if (authHeader?.startsWith("Bearer ")) {
      rawToken = authHeader.slice(7).trim();
    }
  }
  if (!rawToken) {
    const cookieStore = await cookies();
    rawToken = cookieStore.get(SESSION_COOKIE)?.value ?? "";
  }
  if (!rawToken) return null;

  const pool = await ensureMapSchema();
  const tokenHash = sha256Hex(rawToken);
  const res = await pool.query<{
    id: string;
    email: string;
    name: string;
    tenant_id: string;
    consent_location: boolean;
    consent_analytics: boolean;
    expires_at: Date;
  }>(
    `SELECT a.id, a.email, a.name, a.tenant_id, a.consent_location, a.consent_analytics, s.expires_at
     FROM fm_maps.sessions s
     JOIN fm_maps.accounts a ON a.id = s.account_id
     WHERE s.token_hash = $1 AND s.expires_at > NOW()`,
    [tokenHash]
  );
  const row = res.rows[0];
  if (!row) return null;

  return {
    id: row.id,
    email: row.email,
    name: row.name,
    tenantId: row.tenant_id,
    consentLocation: row.consent_location,
    consentAnalytics: row.consent_analytics,
    expiresAt: row.expires_at.toISOString(),
  };
}

export async function revokeCurrentSession(): Promise<void> {
  const cookieStore = await cookies();
  const rawToken = cookieStore.get(SESSION_COOKIE)?.value;
  if (!rawToken) return;
  const pool = await ensureMapSchema();
  await pool.query(`DELETE FROM fm_maps.sessions WHERE token_hash = $1`, [sha256Hex(rawToken)]);
}
