import type { Metadata } from "next";
import { Home } from "@/inside/desk/Home";

export const metadata: Metadata = { title: "Today | KAIROS" };
export default function Page() { return <Home />; }
