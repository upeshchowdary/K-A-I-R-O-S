import type { Metadata } from "next";
import { Grow } from "@/inside/farm/Grow";

export const metadata: Metadata = { title: "Grow more | KAIROS" };
export default async function Page({ searchParams }: { searchParams: Promise<{ field?: string }> }) { const { field } = await searchParams; return <Grow key={field} field={field} />; }
