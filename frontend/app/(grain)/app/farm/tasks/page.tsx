import type { Metadata } from "next";
import { Jobs } from "@/inside/farm/Jobs";

export const metadata: Metadata = { title: "Jobs | KAIROS" };
export default function Page() { return <Jobs />; }
