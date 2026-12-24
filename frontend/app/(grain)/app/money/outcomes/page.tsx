import type { Metadata } from "next";
import { Saved } from "@/inside/trade/Saved";

export const metadata: Metadata = { title: "Savings | KAIROS" };
export default function Page() { return <Saved />; }
