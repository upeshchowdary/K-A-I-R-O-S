import type { Metadata } from "next";
import { News } from "@/inside/help/News";
import { help } from "@/lib/i18n/inside-help";

export const metadata: Metadata = { title: `${help.more.home.pages.notifications![0]} | KAIROS` };
export default function Page() { return <News />; }
