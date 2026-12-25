import type { Metadata } from "next";
import { Group } from "@/inside/supply/Group";

export const metadata: Metadata = { title: "Buy together | KAIROS" };
export default async function Page({ params }: { params: Promise<{ id: string }> }) { return <Group id={(await params).id} />; }
