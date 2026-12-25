import type { Metadata } from "next";
import { Suspense } from "react";
import { Shops } from "@/inside/supply/Shops";

export const metadata: Metadata = { title: "Compare shops | KAIROS" };
export default function Page() { return <Suspense><Shops /></Suspense>; }
