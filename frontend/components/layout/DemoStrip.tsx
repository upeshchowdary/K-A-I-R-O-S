"use client";
import Link from "next/link";
import { useCatalog } from "@/lib/data";
import { FlaskConical, MapPin } from "lucide-react";
import { useI18n } from "@/lib/i18n";
import { useDemo } from "@/lib/store";
import { lt } from "@/lib/demo/types";

/** Persistent, calm workspace context bar: farm + active season + instant switcher. */
export function DemoStrip() {
  const { FARMS, SEASONS } = useCatalog();
  const { d, locale } = useI18n();
  const farmId = useDemo((s) => s.farmId);
  const seasonId = useDemo((s) => s.seasonId);
  const farm = FARMS.find((f) => f.id === farmId);
  const season = SEASONS.find((s) => s.id === seasonId);
  return (
    <div className="demo-strip" role="note">
      <div className="wrap">
        <span className="ds-pill">
          <FlaskConical aria-hidden width={14} height={14} />
          <b>{d.common.demoBadge}</b>
        </span>
        <span aria-hidden className="ds-ctx">·</span>
        <span className="ds-ctx" style={{ display: "inline-flex", alignItems: "center", gap: 5 }}>
          <MapPin aria-hidden width={14} height={14} />
          {farm ? lt(farm.name, locale) : "—"}
          {season ? ` · ${lt(season.name, locale)}` : ""}
        </span>
        <div className="ds-right">
          <Link href="/app/system" className="link" style={{ fontSize: 13 }}>System &amp; vault</Link>
          <span aria-hidden style={{ opacity: 0.4 }}>·</span>
          <Link href="/app/more/settings#farm" className="link" style={{ fontSize: 13 }}>{d.nav.switchFarm}</Link>
        </div>
      </div>
    </div>
  );
}
