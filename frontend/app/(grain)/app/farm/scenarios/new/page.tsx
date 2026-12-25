import type { Metadata } from "next";
import { NewPlan } from "@/inside/farm/NewPlan";

export const metadata: Metadata = { title: "New comparison | KAIROS" };
export default async function Page({ searchParams }: { searchParams: Promise<{ from?: string; field?: string }> }) { const q = await searchParams; return <NewPlan key={`${q.from} ${q.field}`} from={q.from} field={q.field} />; }
