import { headers } from "next/headers";
import type { ReactNode } from "react";
import { Room } from "@/account/Room";
import { waysFor } from "@/lib/auth/server";

/** The room stays while the visitor moves between sign in, sign up and a new password: the grain rearranges itself instead of starting again. */
export default async function AccountLayout({ children }: { children: ReactNode }) {
  return <Room ways={await waysFor((await headers()).get("host") ?? "")}>{children}</Room>;
}
