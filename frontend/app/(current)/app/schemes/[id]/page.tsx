"use client";
import { notFound, useParams } from "next/navigation";
import { SchemeDetail } from "@/components/schemes/Detail";
import { schemeById } from "@/lib/schemes/engine";

export default function SchemePage() {
  const { id } = useParams<{ id: string }>();
  if (!schemeById(id)) notFound();
  return <SchemeDetail id={id} />;
}
