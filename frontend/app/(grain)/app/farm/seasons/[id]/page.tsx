import type { Metadata } from "next";
import { SeasonPage } from "@/inside/farm/Season";

export const metadata: Metadata = { title: "Season | KAIROS" };
/** Each is made at its first visit, then kept. */
export const generateStaticParams = () => [];
export default async function Page({ params }: { params: Promise<{ id: string }> }) { return <SeasonPage id={(await params).id} />; }
