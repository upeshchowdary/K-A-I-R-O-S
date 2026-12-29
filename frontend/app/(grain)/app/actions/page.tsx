import type { Metadata } from "next";
import { Slips } from "@/inside/supply/Slips";

export const metadata: Metadata = { title: "Actions | KAIROS" };
export default function Page() { return <Slips />; }
