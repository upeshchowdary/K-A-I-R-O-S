"use client";
import Link from "next/link";
import { useCatalog } from "@/lib/data";
import { FlaskConical } from "lucide-react";
import { useI18n } from "@/lib/i18n";
import { useDemo } from "@/lib/store";
import { lt } from "@/lib/demo/types";

/** Persistent, calm demo-status strip + current farm/season context (content header, not navigation). */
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
        <FlaskConical aria-hidden width={16} height={16} />
        <b>{d.common.demoBadge}</b>
        <span aria-hidden className="ds-ctx">·</span>
        <span className="ds-ctx">{farm ? lt(farm.name, locale) : "—"}{season ? ` · ${lt(season.name, locale)}` : ""}</span>
        <Link href="/app/more/settings#farm" className="link" style={{ fontSize: 13.5 }}>{d.nav.switchFarm}</Link>
      </div>
    </div>
  );
}
