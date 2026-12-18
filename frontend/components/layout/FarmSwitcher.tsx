"use client";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import * as Popover from "@radix-ui/react-popover";
import { Check, ChevronsUpDown, Plus, ShieldCheck } from "lucide-react";
import { sampleSelection, useCatalog } from "@/lib/data";
import { useI18n } from "@/lib/i18n";
import { useDemo } from "@/lib/store";
import { lt } from "@/lib/demo/types";

/**
 * Farm + season in the header, as one switcher (replaces the context row under the header).
 * Every number in the workspace belongs to this farm and season, so it sits next to the logo on every page.
 */
export function FarmSwitcher({ apiLive }: { apiLive: boolean | null }) {
  const { FARMS, SEASONS } = useCatalog();
  const { d, locale } = useI18n();
  const farmId = useDemo((s) => s.farmId);
  const seasonId = useDemo((s) => s.seasonId);
  const set = useDemo((s) => s.set);
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const farm = FARMS.find((f) => f.id === farmId);
  const season = SEASONS.find((s) => s.id === seasonId);
  const blank = FARMS.find((f) => f.kind === "empty");
  const onBlank = !!blank && farmId === blank.id;
  const seasons = SEASONS.filter((s) => s.farmId === farmId);

  const pickFarm = (id: string) => {
    set("farmId", id);
    set("seasonId", SEASONS.find((s) => s.farmId === id && s.status === "active")?.id ?? SEASONS.find((s) => s.farmId === id)?.id ?? "");
  };
  const startOwnFarm = () => {
    if (!blank) return;
    pickFarm(blank.id);
    setOpen(false);
    router.push("/app/farm/fields?add=1");
  };
  const useSample = () => {
    const s = sampleSelection();
    set("farmId", s.farmId);
    set("seasonId", s.seasonId);
    setOpen(false);
  };

  return (
    <Popover.Root open={open} onOpenChange={setOpen}>
      <Popover.Trigger className="fs-trigger" aria-label={`${d.nav.switchFarm}: ${farm ? lt(farm.name, locale) : d.common.notRecorded}, ${season ? lt(season.name, locale) : ""}`}>
        <span className="fs-farm">{farm ? lt(farm.name, locale) : d.common.notRecorded}</span>
        {season && <span className="fs-season">{lt(season.name, locale)}</span>}
        <ChevronsUpDown aria-hidden className="fs-chev" />
      </Popover.Trigger>
      <Popover.Portal>
        <Popover.Content className="fs-pop" align="start" sideOffset={10} collisionPadding={12}>
          <p className="fs-h">{d.nav.currentFarm}</p>
          <ul className="fs-list">
            {FARMS.filter((f) => f.kind !== "empty" || onBlank).map((f) => (
              <li key={f.id}>
                <button type="button" className="fs-item" aria-pressed={f.id === farmId} onClick={() => pickFarm(f.id)}>
                  <span className="fs-mark" aria-hidden>{lt(f.name, locale).slice(0, 1)}</span>
                  <span className="fs-txt"><span>{lt(f.name, locale)}</span><small>{lt(f.village, locale)}</small></span>
                  {f.id === farmId && <Check aria-hidden className="fs-check" />}
                </button>
              </li>
            ))}
          </ul>
          {seasons.length > 0 && (
            <>
              <p className="fs-h">{d.nav.currentSeason}</p>
              <ul className="fs-list">
                {seasons.map((s) => (
                  <li key={s.id}>
                    <button type="button" className="fs-item" aria-pressed={s.id === seasonId} onClick={() => { set("seasonId", s.id); setOpen(false); }}>
                      <span className="fs-txt"><span>{lt(s.name, locale)}</span><small>{lt(s.crop, locale)}</small></span>
                      <span className="fs-tag" data-s={s.status}>{d.farm.season.status[s.status]}</span>
                      {s.id === seasonId && <Check aria-hidden className="fs-check" />}
                    </button>
                  </li>
                ))}
              </ul>
            </>
          )}
          {onBlank && <p className="fs-note">{d.nav.ownFarmNote}</p>}
          <div className="fs-foot">
            {blank && !onBlank && <button type="button" className="fs-act" onClick={startOwnFarm}><Plus aria-hidden />{d.nav.addOwnFarm}</button>}
            {onBlank && <button type="button" className="fs-act" onClick={useSample}>{d.today.useSampleFarm}</button>}
            <Link href="/app/system" className="fs-act fs-sys" onClick={() => setOpen(false)}>
              <ShieldCheck aria-hidden />{d.nav.systemVault}
              <span className="fs-live" data-live={apiLive === true || undefined}><i aria-hidden />{apiLive ? d.nav.apiLive : d.nav.demoData}</span>
            </Link>
          </div>
        </Popover.Content>
      </Popover.Portal>
    </Popover.Root>
  );
}
