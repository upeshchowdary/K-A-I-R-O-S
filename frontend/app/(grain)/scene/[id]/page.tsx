import { notFound } from "next/navigation";
import { SceneBench } from "@/grain/SceneBench";
/** Development bench: one scene alone, so it can be built and checked by itself. */
export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  if (process.env.NODE_ENV === "production") notFound();
  return <SceneBench id={(await params).id} />;
}
