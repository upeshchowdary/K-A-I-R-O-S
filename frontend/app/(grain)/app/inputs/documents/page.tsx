import type { Metadata } from "next";
import { Suspense } from "react";
import { Bills } from "@/inside/supply/Bills";

export const metadata: Metadata = { title: "Bills and labels | KAIROS" };
export default function Page() { return <Suspense><Bills /></Suspense>; }
