import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Help } from "@/inside/help/Help";
import { More } from "@/inside/help/More";
import { MyData } from "@/inside/help/MyData";
import { News } from "@/inside/help/News";
import { Settings } from "@/inside/help/Settings";
import { help } from "@/lib/i18n/inside-help";

const PAGES = { home: More, notifications: News, settings: Settings, data: MyData, help: Help } as const;
const NAMES: Record<string, string> = { home: help.more.home.title, notifications: help.more.home.pages.notifications![0], settings: help.more.settings.title, data: help.more.settings.mine, help: help.more.home.pages.help![0] };
type Props = { params: Promise<{ section: string }> };
export async function generateMetadata({ params }: Props): Promise<Metadata> { return { title: `${NAMES[(await params).section] ?? "More"} | KAIROS` }; }
export const generateStaticParams = () => Object.keys(PAGES).map((section) => ({ section }));
export default async function Page({ params }: Props) {
  const { section } = await params;
  if (!Object.hasOwn(PAGES, section)) notFound();
  const Show = PAGES[section as keyof typeof PAGES];
  return <Show />;
}
