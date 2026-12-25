import type { Metadata } from "next";
import { CashFlow } from "@/inside/trade/Cash";

export const metadata: Metadata = { title: "Cash flow | KAIROS" };
export default function Page() { return <CashFlow />; }
