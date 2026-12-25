import type { Metadata } from "next";
import { Sources } from "@/inside/help/Sources";
import { help } from "@/lib/i18n/inside-help";

export const metadata: Metadata = { title: `${help.more.sources.title} | KAIROS` };
export default function Page() { return <Sources />; }
