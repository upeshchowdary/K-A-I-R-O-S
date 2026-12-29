import type { Metadata } from "next";
import { More } from "@/inside/help/More";
import { help } from "@/lib/i18n/inside-help";

export const metadata: Metadata = { title: `${help.more.home.title} | KAIROS` };
export default function Page() { return <More />; }
