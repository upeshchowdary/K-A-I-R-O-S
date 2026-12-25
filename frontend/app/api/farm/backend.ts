import { createHash, createPrivateKey, randomUUID, sign } from "node:crypto";
import { readFileSync } from "node:fs";
import { z } from "zod";
import { readMapEnv } from "@/lib/maps/server/env";

/**
 * How this site's own server speaks to the KAIROS backend for the one farmer of this computer.
 * The key and the ids are written by scripts/backend/local.py outside the repository; without that file there is no connection.
 * The browser never sees a token. Only a page opened on this computer may use it: anyone who can call this route acts as that farmer.
 */
const siteSchema = z.object({ api: z.url(), issuer: z.string(), audience: z.string(), subject: z.string(), key: z.string(), tenant: z.uuid(), member: z.uuid(), farms: z.record(z.string(), z.uuid()) });
export type Site = z.infer<typeof siteSchema>;
const LOOPBACK = /^(localhost|127\.0\.0\.1|\[::1\])(:\d{1,5})?$/;

export function site(): Site | null {
  const file = readMapEnv("KAIROS_BACKEND_FILE");
  if (!file) return null;
  try {
    const s = siteSchema.parse(JSON.parse(readFileSync(/*turbopackIgnore: true*/ file, "utf8")));
    return LOOPBACK.test(new URL(s.api).host) ? s : null;
  } catch { return null; }
}

/** From this computer, and from a page of this site: another site open in the same browser cannot write into the farm's book. */
export function mayUse(request: Request): boolean {
  const host = request.headers.get("host") ?? "";
  if (!LOOPBACK.test(host)) return false;
  const from = request.headers.get("sec-fetch-site");
  if (from && from !== "same-origin" && from !== "none") return false;
  const origin = request.headers.get("origin");
  try { return !origin || new URL(origin).host === host; } catch { return false; }
}

const b64 = (x: object) => Buffer.from(JSON.stringify(x)).toString("base64url");
function token(s: Site): string {
  const now = Math.floor(Date.now() / 1000);
  const head = `${b64({ alg: "RS256", typ: "at+jwt", kid: "local" })}.${b64({ iss: s.issuer, aud: s.audience, sub: s.subject, iat: now, exp: now + 120, tenant_id: s.tenant, membership_id: s.member, jti: randomUUID() })}`;
  return `${head}.${sign("RSA-SHA256", Buffer.from(head), createPrivateKey(readFileSync(/*turbopackIgnore: true*/ s.key))).toString("base64url")}`;
}

/** The same record always gets the same id, on every phone and every retry (RFC 9562, version 5). */
export function steady(s: Site, name: string): string {
  const h = createHash("sha1").update(Buffer.from(s.member.replaceAll("-", ""), "hex")).update(name).digest().subarray(0, 16);
  h[6] = (h[6]! & 0x0f) | 0x50; h[8] = (h[8]! & 0x3f) | 0x80;
  const x = h.toString("hex");
  return `${x.slice(0, 8)}-${x.slice(8, 12)}-${x.slice(12, 16)}-${x.slice(16, 20)}-${x.slice(20)}`;
}

export interface Answer<T = unknown> { status: number; data: T | null; code: string }
/** status 0: the backend did not answer. */
export async function ask<T>(s: Site, path: string, init: { method?: string; body?: unknown; key?: string } = {}): Promise<Answer<T>> {
  try {
    const res = await fetch(`${s.api}/api/v1${path}`, {
      method: init.method ?? "GET", cache: "no-store", redirect: "error", signal: AbortSignal.timeout(10_000), body: init.body === undefined ? undefined : JSON.stringify(init.body),
      headers: { Authorization: `Bearer ${token(s)}`, ...(init.body === undefined ? {} : { "Content-Type": "application/json" }), ...(init.key ? { "Idempotency-Key": init.key } : {}) },
    });
    const data = (await res.json().catch(() => null)) as (T & { error?: { code?: string } }) | null;
    return { status: res.status, data: res.ok ? data : null, code: res.ok ? "" : data?.error?.code ?? `HTTP_${res.status}` };
  } catch { return { status: 0, data: null, code: "AWAY" }; }
}
