import type { Metadata } from "next";
import { Gone } from "@/inside/help/Gone";

export const metadata: Metadata = { title: "Page not found | KAIROS" };
export default function NotFound() { return <Gone />; }
