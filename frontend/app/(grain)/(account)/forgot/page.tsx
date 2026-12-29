import type { Metadata } from "next";
import { Forgot } from "@/account/Forms";
import { visit, type Query } from "@/lib/auth/visit";
import { account } from "@/lib/i18n/account";

export const metadata: Metadata = { title: account.title.forgot, description: account.about.forgot };
export default async function Page({ searchParams }: { searchParams: Query }) { return <Forgot to={(await visit(searchParams)).to} />; }
