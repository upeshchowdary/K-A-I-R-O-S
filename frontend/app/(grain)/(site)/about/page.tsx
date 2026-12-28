import type { Metadata } from "next";
import { AboutPage } from "@/components/story/AboutPage";
export const metadata: Metadata = { title: "About, KAIROS" };
export default function Page() { return <div className="scene-in"><AboutPage /></div>; }
