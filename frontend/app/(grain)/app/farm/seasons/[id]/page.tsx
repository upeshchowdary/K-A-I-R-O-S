import type { Metadata } from "next";
import { SeasonPage } from "@/inside/farm/Season";

export const metadata: Metadata = { title: "Season | KAIROS" };
export default async function Page({ params }: { params: Promise<{ id: string }> }) { return <SeasonPage id={(await params).id} />; }
