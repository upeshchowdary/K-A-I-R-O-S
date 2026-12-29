import type { Metadata } from "next";
import { Group } from "@/inside/supply/Group";

export const metadata: Metadata = { title: "Buy together | KAIROS" };
/** Each is made at its first visit, then kept. */
export const generateStaticParams = () => [];
export default async function Page({ params }: { params: Promise<{ id: string }> }) { return <Group id={(await params).id} />; }
