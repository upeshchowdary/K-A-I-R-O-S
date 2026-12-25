import type { Metadata } from "next";
import { Suspense } from "react";
import { AskPage } from "@/inside/help/Ask";

export const metadata: Metadata = { title: "Ask KAIROS" };
export default function Page() { return <Suspense><AskPage /></Suspense>; }
