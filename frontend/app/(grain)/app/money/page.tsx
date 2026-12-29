import type { Metadata } from "next";
import { Money } from "@/inside/trade/Money";

export const metadata: Metadata = { title: "Money | KAIROS" };
export default function Page() { return <Money />; }
