import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { authFor } from "./server";

export type Query = Promise<Record<string, string | string[] | undefined>>;
/** What the address asks for; whoever is signed in already goes straight to the farm. */
export async function visit(query: Query) {
  const h = await headers(), auth = await authFor(h.get("host") ?? ""); if (auth && (await auth.api.getSession({ headers: h }).catch(() => null))) redirect("/app/today");
  const q = await query, one = (k: string) => (typeof q[k] === "string" ? (q[k] as string) : undefined); return { to: one("to"), failed: one("error") };
}
