import type { Metadata } from "next";
import { FieldPage } from "@/inside/farm/Field";

export const metadata: Metadata = { title: "Field | KAIROS" };
export default async function Page({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ tab?: string; tell?: string }> }) { const { id } = await params, { tab, tell } = await searchParams; return <FieldPage key={`${id} ${tab}`} id={id} tab={tab} tell={!!tell} />; }
