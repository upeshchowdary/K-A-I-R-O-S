import type { Metadata } from "next";
import { Live } from "@/inside/live/Live";

export const metadata: Metadata = { title: "Today | KAIROS" };
export default function Page() { return <Live />; }
