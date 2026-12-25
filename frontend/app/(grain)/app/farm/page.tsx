import type { Metadata } from "next";
import { Home } from "@/inside/farm/Home";

export const metadata: Metadata = { title: "My farm | KAIROS" };
export default function Page() { return <Home />; }
