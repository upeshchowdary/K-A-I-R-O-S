import type { Metadata } from "next";
import { SignUp } from "@/account/Forms";
import { visit, type Query } from "@/lib/auth/visit";
import { account } from "@/lib/i18n/account";

export const metadata: Metadata = { title: account.title.up };
export default async function Page({ searchParams }: { searchParams: Query }) { return <SignUp to={(await visit(searchParams)).to} />; }
