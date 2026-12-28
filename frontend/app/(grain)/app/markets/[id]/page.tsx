import type { Metadata } from "next";
import { Suspense } from "react";
import { Ghost } from "@/inside/kit";
import { Mandi } from "@/inside/trade/OneMandi";

export const metadata: Metadata = { title: "Mandi | KAIROS" };
/** Each is made at its first visit, then kept. */
export const generateStaticParams = () => [];
export default function Page() { return <Suspense fallback={<Ghost h="32rem" />}><Mandi /></Suspense>; }
