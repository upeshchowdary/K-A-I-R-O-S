import type { Metadata } from "next";
import { SignIn } from "@/account/Forms";
import { visit, type Query } from "@/lib/auth/visit";
import { account } from "@/lib/i18n/account";

export const metadata: Metadata = { title: account.title.in, description: account.about.in };
export default async function Page({ searchParams }: { searchParams: Query }) { return <SignIn {...(await visit(searchParams))} />; }
