import type { Metadata } from "next";
import { Suspense } from "react";
import { Entry } from "@/inside/trade/Entry";
import { Ghost } from "@/inside/kit";

export const metadata: Metadata = { title: "Add an entry | KAIROS" };
export default function Page() { return <Suspense fallback={<Ghost h="32rem" />}><Entry /></Suspense>; }
