import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { headers } from "next/headers";
import { Opening } from "@/account/Forms";
import { authFor } from "@/lib/auth/server";
import { one, type Query } from "@/lib/auth/visit";
import { account } from "@/lib/i18n/account";

export const metadata: Metadata = { title: account.title.in };
/** Google brings people back here: their own things are fetched before the farm opens. */
export default async function Page({ searchParams }: { searchParams: Query }) {
  const h = await headers(), auth = await authFor(h.get("host") ?? ""), me = auth && (await auth.api.getSession({ headers: h, query: { disableRefresh: true } }).catch(() => null)); if (!me) redirect("/sign-in?error=google");
  return <Opening user={me.user.id} to={one(await searchParams, "to")} />;
}
