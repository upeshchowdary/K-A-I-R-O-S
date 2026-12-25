import type { Metadata } from "next";
import { Schemes } from "@/inside/help/Schemes";

export const metadata: Metadata = { title: "Schemes | KAIROS" };
export default function Page() { return <Schemes />; }
