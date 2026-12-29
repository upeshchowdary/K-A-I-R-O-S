import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Scheme } from "@/inside/help/Scheme";
import { schemeById } from "@/lib/schemes/engine";

type Props = { params: Promise<{ id: string }> };
export async function generateMetadata({ params }: Props): Promise<Metadata> { const m = schemeById((await params).id); return { title: m ? `${m.title.en} | KAIROS` : "Page not found | KAIROS" }; }
/** Each is made at its first visit, then kept. */
export const generateStaticParams = () => [];
export default async function Page({ params }: Props) {
  const { id } = await params;
  if (!schemeById(id)) notFound();
  return <Scheme id={id} />;
}
