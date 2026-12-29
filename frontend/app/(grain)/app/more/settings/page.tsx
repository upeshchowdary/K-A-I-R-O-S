import type { Metadata } from "next";
import { Settings } from "@/inside/help/Settings";
import { help } from "@/lib/i18n/inside-help";

export const metadata: Metadata = { title: `${help.more.settings.title} | KAIROS` };
export default function Page() { return <Settings />; }
