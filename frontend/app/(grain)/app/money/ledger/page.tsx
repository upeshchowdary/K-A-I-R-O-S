import type { Metadata } from "next";
import { Suspense } from "react";
import { Ghost } from "@/inside/kit";
import { Book } from "@/inside/trade/Book";

export const metadata: Metadata = { title: "All entries | KAIROS" };
export default function Page() { return <Suspense fallback={<Ghost h="32rem" />}><Book /></Suspense>; }
