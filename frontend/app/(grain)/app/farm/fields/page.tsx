import type { Metadata } from "next";
import { Fields } from "@/inside/farm/Fields";

export const metadata: Metadata = { title: "Fields | KAIROS" };
export default async function Page({ searchParams }: { searchParams: Promise<{ add?: string }> }) { return <Fields add={(await searchParams).add === "1"} />; }
