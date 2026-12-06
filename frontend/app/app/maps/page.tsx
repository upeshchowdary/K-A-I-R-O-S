"use client";
import { Suspense } from "react";
import { PageHeader } from "@/components/layout/PageHeader";
import { MapsExplorer } from "@/components/maps/MapsExplorer";

export default function MapsPage() {
  return (
    <>
      <PageHeader />
      <Suspense><MapsExplorer /></Suspense>
    </>
  );
}
