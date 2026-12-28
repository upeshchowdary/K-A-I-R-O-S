import type { Metadata } from "next";
import { PlanPage } from "@/inside/farm/Plan";

export const metadata: Metadata = { title: "Plan comparison | KAIROS" };
/** Each is made at its first visit, then kept. */
export const generateStaticParams = () => [];
export default async function Page({ params }: { params: Promise<{ id: string }> }) { return <PlanPage id={(await params).id} />; }
