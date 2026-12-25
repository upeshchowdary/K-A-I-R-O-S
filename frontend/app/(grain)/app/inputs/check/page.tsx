import type { Metadata } from "next";
import { Suspense } from "react";
import { Check } from "@/inside/supply/Check";

export const metadata: Metadata = { title: "Check a purchase | KAIROS" };
export default function Page() { return <Suspense><Check /></Suspense>; }
