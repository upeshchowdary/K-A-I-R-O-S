"use client";
import { useI18n } from "@/lib/i18n";
import type { Guidance } from "@/lib/data";

const ORDER: Guidance["tier"][] = ["farmer-report", "association", "adjusted-estimate", "experiment"];

/** Evidence strength as a 4-step scale with text label (never colour or a fake confidence %). */
export function TierMeter({ tier }: { tier: Guidance["tier"] }) {
  const { d } = useI18n();
  const n = ORDER.indexOf(tier) + 1;
  return (
    <span className="tier" title={d.know.tierHelp[tier]}>
      <span className="tier-bars" aria-hidden>{ORDER.map((t, i) => <i key={t} data-on={i < n || undefined} />)}</span>
      <span className="tier-l">{d.know.tiers[tier]}</span>
    </span>
  );
}
