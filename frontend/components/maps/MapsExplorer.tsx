"use client";
import { useSearchParams, usePathname, useRouter } from "next/navigation";
import { useI18n } from "@/lib/i18n";
import { usePageControl } from "@/lib/assistant/store";
import { Atlas } from "@/features/atlas/Atlas";

export function MapsExplorer() {
  const params = useSearchParams();
  const path = usePathname();
  const nav = useRouter();
  const { d } = useI18n();

  usePageControl("maps", (patch) => {
    const p = new URLSearchParams(params.toString());
    for (const key of ["mode", "layer", "view", "selected", "date"] as const) {
      const val = patch[key];
      if (typeof val === "string" && val) p.set(key, val);
      else if (val === null) p.delete(key);
    }
    const qs = p.toString();
    nav.replace(qs ? `${path}?${qs}` : path, { scroll: false });
  });

  return (
    <div className="map-workspace-root">
      <h1 className="sr-only">{d.routes.maps.title}</h1>
      <Atlas />
    </div>
  );
}
