import type { Metadata } from "next";
import { Suspense } from "react";
import { Ghost } from "@/inside/kit";
import { Prices } from "@/inside/trade/Prices";

export const metadata: Metadata = { title: "Markets | KAIROS" };
export default function Page() { return <Suspense fallback={<Ghost h="32rem" />}><Prices /></Suspense>; }
