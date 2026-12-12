"use client";
import Link from "next/link";
import { useCatalog } from "@/lib/data";
import { useI18n } from "@/lib/i18n";
import { useDemo } from "@/lib/store";
import { lt } from "@/lib/demo/types";

/** Context line under the header: which farm and season every number on the page belongs to. */
export function DemoStrip() {
  const { FARMS, SEASONS } = useCatalog();
  const { d, locale } = useI18n();
  const farmId = useDemo((s) => s.farmId);
  const seasonId = useDemo((s) => s.seasonId);
  const farm = FARMS.find((f) => f.id === farmId);
  const season = SEASONS.find((s) => s.id === seasonId);
  return (
    <div className="demo-strip" role="note" aria-label={d.common.demoBadge}>
      <div className="wrap">
        <b>{farm ? lt(farm.name, locale) : d.common.notRecorded}</b>
        {season && <><span className="ds-sep" aria-hidden /><span className="ds-ctx-season">{lt(season.name, locale)}</span></>}
        <div className="ds-right">
          <Link href="/app/more/settings#farm">{d.nav.switchFarm}</Link>
          <Link href="/app/system">{d.nav.systemVault}</Link>
        </div>
      </div>
    </div>
  );
}
