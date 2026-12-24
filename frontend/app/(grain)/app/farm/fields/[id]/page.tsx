import type { Metadata } from "next";
import { FieldPage } from "@/inside/farm/Field";

export const metadata: Metadata = { title: "Field | KAIROS" };
export default async function Page({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ tab?: string }> }) { return <FieldPage id={(await params).id} tab={(await searchParams).tab} />; }
