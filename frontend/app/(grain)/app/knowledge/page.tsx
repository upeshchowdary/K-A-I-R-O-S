import type { Metadata } from "next";
import { Knowledge } from "@/inside/help/Knowledge";

export const metadata: Metadata = { title: "Knowledge | KAIROS" };
export default function Page() { return <Knowledge />; }
