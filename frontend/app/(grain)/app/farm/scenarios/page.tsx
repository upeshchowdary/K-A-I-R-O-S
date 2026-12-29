import type { Metadata } from "next";
import { PlanList } from "@/inside/farm/PlanList";

export const metadata: Metadata = { title: "Compare plans | KAIROS" };
export default function Page() { return <PlanList />; }
