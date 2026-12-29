import type { Metadata } from "next";
import { Suspense } from "react";
import { Ghost } from "@/inside/kit";
import { Harvest } from "@/inside/trade/Harvest";

export const metadata: Metadata = { title: "Ways to sell | KAIROS" };
export default function Page() { return <Suspense fallback={<Ghost h="32rem" />}><Harvest /></Suspense>; }
