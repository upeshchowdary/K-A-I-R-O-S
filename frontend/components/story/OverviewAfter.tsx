"use client";
/**
 * Overview (/) after the photographic film: the case in one statement, the real delta from orbit, the
 * product on one ruled page (live weather beside sample market and money figures), then the close.
 */
import { ArrowUpRight } from "lucide-react";
import { useCatalog, useReportingSeason } from "@/lib/data";
import { useI18n } from "@/lib/i18n";
import { useDemo } from "@/lib/store";
import { formatDate } from "@/lib/format";
import { lt } from "@/lib/demo/types";
import { Money, Status } from "@/components/ui/primitives";
import { TactileButton } from "@/components/ui/MotionPrimitives";
import { LiveWeatherNow } from "@/components/features/LiveWeatherNow";
import { DeltaStage } from "./v2/DeltaStage";
import { ScrubWords, SplitReveal, useRefreshOnFonts } from "./v2/motion";
import "@/styles/v2.css";

export function OverviewAfter() {
  const { d } = useI18n();
  const o = d.ov2;
  const { margin, MARKETS, priceSeries, lastReported, MARKET_DEFAULTS, SEASONS } = useCatalog();
  const ledger = useDemo((s) => s.ledger);
  const season = useReportingSeason();
  const m = margin(ledger, season, "actual");
  const mk = MARKETS.find((x) => x.id === MARKET_DEFAULTS.marketId) ?? MARKETS[0]!;
  const last = lastReported(priceSeries(mk.id));
  const seasonName = SEASONS.find((x) => x.id === season);
  useRefreshOnFonts();

  return (
    <div className="v2 ov-after">
      <section className="v2-statement" aria-labelledby="ov-why">
        <div className="v2-in">
          <p className="v2-eyebrow" id="ov-why">{o.bridgeEyebrow}</p>
          <ScrubWords className="v2-say">{o.bridge}</ScrubWords>
        </div>
      </section>

      <DeltaStage id="ov-delta" level="h2" stamp={o.deltaStamp} heading={o.deltaTitle} lede={o.deltaLede} />

      <section className="ov-tri" aria-labelledby="ov-tri-h">
        <div className="v2-in">
          <p className="v2-eyebrow">{o.triEyebrow}</p>
          <SplitReveal className="v2-h2" id="ov-tri-h">{o.triTitle}</SplitReveal>
          <div className="ov-tri-grid">
            <div className="ov-tri-col">
              <p className="ov-tri-k"><Status tone="ok">{o.live}</Status> {o.field}</p>
              <LiveWeatherNow />
            </div>
            <div className="ov-tri-col">
              <p className="ov-tri-k"><Status tone="none">{o.sample}</Status> {o.market}</p>
              <p className="stamp">{lt(mk.name, "en")} · {MARKET_DEFAULTS.variety} · {last ? formatDate(last.date, "en") : d.common.notRecorded}</p>
              <p className="ov-big num"><Money value={last?.modal} /><span className="ov-unit"> / {d.units.quintal}</span></p>
              <p className="meta">{d.today.notAnOffer}</p>
            </div>
            <div className="ov-tri-col">
              <p className="ov-tri-k"><Status tone="none">{o.sample}</Status> {o.money}</p>
              <p className="stamp">{seasonName ? lt(seasonName.name, "en") : ""}</p>
              <p className="ov-big num"><Money value={m.net} /></p>
              <p className="meta">{d.today.actualNet}</p>
            </div>
          </div>
        </div>
      </section>

      <section className="v2-cta" aria-labelledby="ov-cta">
        <div className="v2-in">
          <p className="v2-eyebrow">{d.pub2.ctaEyebrow}</p>
          <SplitReveal className="v2-mega" id="ov-cta">{d.pub.ctaTitle}</SplitReveal>
          <p className="v2-lede v2-lede-ink">{d.pub2.ctaBody}</p>
          <div className="v2-ctas">
            <TactileButton variant="primary" size="lg" magnetic href="/demo/start">{d.pub2.openDemo}<ArrowUpRight aria-hidden /></TactileButton>
            <TactileButton variant="secondary" size="lg" href="/features">{d.nav.features}</TactileButton>
          </div>
        </div>
      </section>
    </div>
  );
}
