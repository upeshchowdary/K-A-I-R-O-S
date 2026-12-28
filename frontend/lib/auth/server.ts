import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { betterAuth } from "better-auth";
import { getMigrations } from "better-auth/db/migration";
import { after } from "next/server";
import { Pool } from "pg";
import { readMapEnv } from "@/lib/maps/server/env";
import { canMail, send } from "./mail";
import { authOptions, type AuthParts, type Letter } from "./options";

/** Which ways in this copy of the site can offer. `open`: accounts are kept here at all. `mail`: how the code for a forgotten password travels; `window`: on the owner's own computer without a mail account, the code is printed by the site's own program. */
export interface Ways { open: boolean; google: boolean; mail: "sent" | "window" | "none" }
const NONE: Ways = { open: false, google: false, mail: "none" };
const LOOPBACK = /^(localhost|127\.0\.0\.1|\[::1\])(:\d{1,5})?$/;

/** The one address this site answers sign-ins for. Online it must be named; a guessed Host header is never believed. */
export function siteUrl(host: string): { url: string; local: boolean } | null {
  const set = readMapEnv("AUTH_URL") || (process.env.VERCEL_ENV === "production" && process.env.VERCEL_PROJECT_PRODUCTION_URL ? `https://${process.env.VERCEL_PROJECT_PRODUCTION_URL}` : "");
  const online = !!(process.env.VERCEL || process.env.RENDER);
  if (!online && LOOPBACK.test(host)) return { url: `http://${host}`, local: true };
  try { const u = new URL(set); return u.protocol === "https:" ? { url: u.origin, local: false } : null; } catch { return null; }
}

const google = () => { const clientId = readMapEnv("GOOGLE_CLIENT_ID"), clientSecret = readMapEnv("GOOGLE_CLIENT_SECRET"); return clientId && clientSecret ? { clientId, clientSecret } : undefined; };

async function database(local: boolean): Promise<AuthParts["database"] | null> {
  const url = readMapEnv("AUTH_DATABASE_URL"); if (url) {
    const pool = new Pool({ connectionString: url, max: 3, idleTimeoutMillis: 10_000, connectionTimeoutMillis: 10_000 });
    // the database sleeps when nobody comes and drops waiting connections; unheard, that would end the whole program. The next question opens a new one.
    pool.on("error", (e) => console.warn("Accounts: a waiting connection was closed:", e.message)); return pool;
  }
  if (!local) return null; // an online copy without its database keeps no accounts rather than losing them
  const { DatabaseSync } = await import("node:sqlite"), dir = join(/*turbopackIgnore: true*/ process.cwd(), ".data"); mkdirSync(dir, { recursive: true });
  return new DatabaseSync(join(/*turbopackIgnore: true*/ dir, "accounts.sqlite")) as AuthParts["database"];
}

async function open(url: string, local: boolean) {
  const secret = readMapEnv("AUTH_SECRET"); if (secret.length < 32) return null;
  const db = await database(local); if (!db) return null;
  const post = async (l: Letter) => { if (local && !canMail()) { console.info(`\n  KAIROS, on this computer only. No mail account is set up, so here is what would have been sent to ${l.to}: ${l.code}\n`); return; } await send(l, url); };
  // letters go out after the answer, so the time an answer takes does not tell whether an address has an account
  const options = authOptions({ url, secret, database: db, google: google(), send: post, later: (p) => after(() => p) });
  if (local && !readMapEnv("AUTH_DATABASE_URL")) await (await getMigrations(options)).runMigrations();
  return betterAuth(options);
}
export type Auth = NonNullable<Awaited<ReturnType<typeof open>>>;

const kept = globalThis as { kairosAuth?: Map<string, Promise<Auth | null>> };
/** Null when this copy of the site has no accounts set up. */
export function authFor(host: string): Promise<Auth | null> {
  const at = siteUrl(host); if (!at) return Promise.resolve(null);
  const all = (kept.kairosAuth ??= new Map()), key = `${at.url} ${!!google()}`; let a = all.get(key);
  if (!a) { a = open(at.url, at.local).catch((e) => { all.delete(key); console.error("Accounts could not be opened:", e instanceof Error ? e.message : e); return null; }); all.set(key, a); }
  return a;
}

export async function waysFor(host: string): Promise<Ways> {
  const at = siteUrl(host); if (!at || !(await authFor(host))) return NONE;
  return { open: true, google: !!google(), mail: canMail() ? "sent" : at.local ? "window" : "none" };
}
