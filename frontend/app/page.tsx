import type { Metadata } from "next";
import { StoryPage } from "@/components/story/StoryPage";

export const metadata: Metadata = { title: "KAIROS — Every season. Every decision. A better-informed harvest." };
export default function Home() { return <StoryPage />; }
