import type { Metadata } from "next";
import { MyData } from "@/inside/help/MyData";
import { help } from "@/lib/i18n/inside-help";

export const metadata: Metadata = { title: `${help.more.settings.mine} | KAIROS` };
export default function Page() { return <MyData />; }
