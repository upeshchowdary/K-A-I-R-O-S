import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { authFor } from "./server";

export type Query = Promise<Record<string, string | string[] | undefined>>;
/** What the address asks for; whoever is signed in already goes straight to the farm. */
export async function visit(query: Query) {
  const h = await headers(), auth = await authFor(h.get("host") ?? ""); if (auth && (await auth.api.getSession({ headers: h }).catch(() => null))) { const to = one(await query, "to"); redirect(to ? `/opening?to=${encodeURIComponent(to)}` : "/opening"); }
  const q = await query; return { to: one(q, "to"), failed: one(q, "error") };
}
export const one = (q: Awaited<Query>, k: string) => (typeof q[k] === "string" ? (q[k] as string) : undefined);
