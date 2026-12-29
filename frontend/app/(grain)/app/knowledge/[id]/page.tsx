import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Practice } from "@/inside/help/Practice";
import { practiceById } from "@/lib/knowledge/library";

type Props = { params: Promise<{ id: string }> };
export async function generateMetadata({ params }: Props): Promise<Metadata> { const p = practiceById((await params).id); return { title: p ? `${p.title} | KAIROS` : "Page not found | KAIROS" }; }
/** Each is made at its first visit, then kept. */
export const generateStaticParams = () => [];
export default async function Page({ params }: Props) {
  const { id } = await params;
  if (!practiceById(id)) notFound();
  return <Practice id={id} />;
}
