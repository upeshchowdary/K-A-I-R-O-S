"use client";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Plus } from "lucide-react";
import { sampleSelection, useCatalog } from "@/lib/data";
import { useI18n } from "@/lib/i18n";
import { useDemo } from "@/lib/store";
import { lt } from "@/lib/demo/types";

/** Context line under the header: which farm and season every number on the page belongs to. */
export function DemoStrip() {
  const { FARMS, SEASONS } = useCatalog();
  const { d, locale } = useI18n();
  const farmId = useDemo((s) => s.farmId);
  const seasonId = useDemo((s) => s.seasonId);
  const set = useDemo((s) => s.set);
  const router = useRouter();
  const blank = FARMS.find((f) => f.kind === "empty");
  /** opens the farmer's own blank farm on the add-field form; the sample farm stays available in Settings */
  const startOwnFarm = () => {
    if (!blank) return;
    set("farmId", blank.id);
    set("seasonId", SEASONS.find((s) => s.farmId === blank.id)?.id ?? "");
    router.push("/app/farm/fields?add=1");
  };
  const farm = FARMS.find((f) => f.id === farmId);
  const season = SEASONS.find((s) => s.id === seasonId);
  return (
    <div className="demo-strip" role="note" aria-label={d.common.demoBadge}>
      <div className="wrap">
        <b>{farm ? lt(farm.name, locale) : d.common.notRecorded}</b>
        {season && <span className="ds-ctx-season">{lt(season.name, locale)}</span>}
        {blank && farmId === blank.id && <span className="ds-note">{d.nav.ownFarmNote}</span>}
        <div className="ds-right">
          {blank && farmId !== blank.id && <button type="button" className="ds-add" onClick={startOwnFarm}><Plus aria-hidden />{d.nav.addOwnFarm}</button>}
          {blank && farmId === blank.id && <button type="button" className="ds-add" onClick={() => { const sample = sampleSelection(); set("farmId", sample.farmId); set("seasonId", sample.seasonId); }}>{d.today.useSampleFarm}</button>}
          <Link href="/app/more/settings#farm">{d.nav.switchFarm}</Link>
          <Link href="/app/system">{d.nav.systemVault}</Link>
        </div>
      </div>
    </div>
  );
}
