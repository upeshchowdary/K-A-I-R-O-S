import type { Metadata } from "next";
import { Supply } from "@/inside/trade/Supply";

export const metadata: Metadata = { title: "Supply | KAIROS" };
export default function Page() { return <Supply />; }
