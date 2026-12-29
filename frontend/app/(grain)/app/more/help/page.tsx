import type { Metadata } from "next";
import { Help } from "@/inside/help/Help";
import { help } from "@/lib/i18n/inside-help";

export const metadata: Metadata = { title: `${help.more.home.pages.help![0]} | KAIROS` };
export default function Page() { return <Help />; }
