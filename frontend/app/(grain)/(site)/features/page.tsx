import type { Metadata } from "next";
import { FeaturesPage } from "@/components/story/FeaturesPage";
export const metadata: Metadata = { title: "Features, KAIROS" };
export default function Page() { return <div className="scene-in"><FeaturesPage /></div>; }
