import type { Metadata } from "next"; import { Today } from "@/grain/app/today/Today";
export const metadata: Metadata = { title: "Today | KAIROS" };
export default function Page() { return <Today />; }
