import type { Metadata } from "next";
import { SlipPage } from "@/inside/supply/Slips";

export const metadata: Metadata = { title: "Slip | KAIROS" };
export default async function Page({ params }: { params: Promise<{ id: string }> }) { return <SlipPage id={(await params).id} />; }
