import type { Metadata } from "next";
import { Maps } from "@/inside/maps/Maps";

export const metadata: Metadata = { title: "Maps | KAIROS" };
export default function Page() { return <Maps />; }
