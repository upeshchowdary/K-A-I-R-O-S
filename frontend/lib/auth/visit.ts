import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { NEW_HERE } from "./google";
import { authFor } from "./server";

export type Query = Promise<Record<string, string | string[] | undefined>>;
/** What the address asks for; whoever is signed in already goes straight to the farm. */
export async function visit(query: Query) {
  const h = await headers(), auth = await authFor(h.get("host") ?? ""); if (auth && (await auth.api.getSession({ headers: h, query: { disableRefresh: true } }).catch(() => null))) { const to = one(await query, "to"); redirect(to ? `/opening?to=${encodeURIComponent(to)}` : "/opening"); }
  const q = await query, to = one(q, "to"), failed = one(q, "error"); if (failed === NEW_HERE) redirect(`/sign-up?google=1${to ? `&to=${encodeURIComponent(to)}` : ""}`); return { to, failed };
}
/** Somebody new whom Google has just named: only a username and a password are missing. Null when they waited too long; undefined when Google was not asked. */
export async function joining(query: Query) {
  if (one(await query, "google") !== "1") return undefined; const h = await headers(), auth = await authFor(h.get("host") ?? ""); return (await auth?.api.googleWaiting({ headers: h }).catch(() => null)) ?? null;
}
export const one = (q: Awaited<Query>, k: string) => (typeof q[k] === "string" ? (q[k] as string) : undefined);
