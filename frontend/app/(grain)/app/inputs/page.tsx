import type { Metadata } from "next";
import { Shed } from "@/inside/supply/Shed";

export const metadata: Metadata = { title: "Inputs | KAIROS" };
export default function Page() { return <Shed />; }
