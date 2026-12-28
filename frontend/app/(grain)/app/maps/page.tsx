import type { Metadata } from "next";
import { Suspense } from "react";
import { Ghost } from "@/inside/kit";
import { Maps } from "@/inside/maps/Maps";

export const metadata: Metadata = { title: "Maps | KAIROS" };
/** The address says what the map shows, and only the device knows the address: until then its place is held. */
export default function Page() { return <Suspense fallback={<Ghost h="100%" />}><Maps /></Suspense>; }
