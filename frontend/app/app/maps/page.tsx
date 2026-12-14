"use client";
import { Suspense } from "react";
import { MapsExplorer } from "@/components/maps/MapsExplorer";

export default function MapsPage() {
  return (
    <Suspense>
      <MapsExplorer />
    </Suspense>
  );
}
