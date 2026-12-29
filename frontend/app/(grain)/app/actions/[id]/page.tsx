import type { Metadata } from "next";
import { SlipPage } from "@/inside/supply/Slips";

export const metadata: Metadata = { title: "Slip | KAIROS" };
/** Each is made at its first visit, then kept. */
export const generateStaticParams = () => [];
export default async function Page({ params }: { params: Promise<{ id: string }> }) { return <SlipPage id={(await params).id} />; }
