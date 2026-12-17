"use client";
/**
 * Overview (/) after the photographic film: the rest of the season as one ruled list (chapters 04–10 of
 * the copy deck, each opening its part of the workspace), the product on one ruled page (live weather
 * beside sample market and money figures), then the close. Below the film it wears the workspace's "Dye and Water"
 * (styles/dye-overview.css): each row and parcel takes the dye of the workspace page it opens.
 */
import Link from "next/link";
import { ArrowUpRight } from "lucide-react";
import overview from "@/lib/i18n/overview.en.json";
import { useCatalog, useReportingSeason } from "@/lib/data";
import { useI18n } from "@/lib/i18n";
import { useDemo } from "@/lib/store";
import { formatDate } from "@/lib/format";
import { lt } from "@/lib/demo/types";
import { Money, Status } from "@/components/ui/primitives";
import { TactileButton } from "@/components/ui/MotionPrimitives";
import { LiveWeatherNow } from "@/components/features/LiveWeatherNow";
import { dyeForPath } from "@/components/ws/dye";
import { SplitReveal, useRefreshOnFonts, useTouchMotion } from "./v2/motion";
import "@fontsource-variable/anek-latin/wdth.css";
import "@/styles/v2.css";
import "@/styles/dye-overview.css";

/** the season after the film: copy-deck chapter → the workspace page its call to action opens */
const SEASON: Array<{ id: string; href: string; note?: boolean }> = [
  { id: "ch04", href: "/app/farm" },
  { id: "ch05", href: "/app/maps" },
  { id: "ch06", href: "/app/farm/scenarios" },
  { id: "ch07", href: "/app/inputs/documents", note: true },
  { id: "ch08", href: "/app/inputs/quotes" },
  { id: "ch09", href: "/app/markets" },
  { id: "ch10", href: "/app/money" },
];
type DeckChapter = { kicker: string; headline: string; support: string; proof?: string; ctas: { primary?: string } };
const deck = overview.chapters as Record<string, DeckChapter>;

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
  useTouchMotion();

  return (
    <div className="v2 ov-after ovd dye-indigo">
      <section className="ov-season" id="ov-season" tabIndex={-1} aria-labelledby="ov-season-h">
        <div className="v2-in">
          <div className="ov-season-head">
            <div>
              <p className="v2-eyebrow">{o.seasonEyebrow}</p>
              <SplitReveal className="v2-h2" id="ov-season-h">{o.seasonTitle}</SplitReveal>
            </div>
            <p className="v2-lede v2-lede-ink">{o.seasonLede}</p>
          </div>
          <ol className="ov-season-list">
            {SEASON.map(({ id, href, note }) => {
              const c = deck[id];
              if (!c) return null;
              const [n, name] = c.kicker.split(" · ");
              return (
                <li key={id} className={`dye-${dyeForPath(href)}`}>
                  <Link className="ov-row" href={href}>
                    <span className="ov-row-n" aria-hidden>{n}</span>
                    <span className="ov-row-main">
                      <span className="ov-row-k">{name ?? c.kicker}</span>
                      <span className="ov-row-h">{c.headline}</span>
                    </span>
                    <span className="ov-row-s">{c.support}{note && c.proof ? <em> {c.proof}.</em> : null}</span>
                    <span className="ov-row-go">{c.ctas.primary}<ArrowUpRight aria-hidden /></span>
                  </Link>
                </li>
              );
            })}
          </ol>
        </div>
      </section>

      <section className="ov-tri" aria-labelledby="ov-tri-h">
        <div className="v2-in">
          <p className="v2-eyebrow">{o.triEyebrow}</p>
          <SplitReveal className="v2-h2" id="ov-tri-h">{o.triTitle}</SplitReveal>
          <div className="ov-tri-grid">
            <div className={`ov-tri-col dye-${dyeForPath("/app/farm/weather")}`}>
              <p className="ov-tri-k"><Status tone="ok">{o.live}</Status> {o.field}</p>
              <LiveWeatherNow />
            </div>
            <div className={`ov-tri-col dye-${dyeForPath("/app/markets")}`}>
              <p className="ov-tri-k"><Status tone="none">{o.sample}</Status> {o.market}</p>
              <p className="stamp">{lt(mk.name, "en")} · {MARKET_DEFAULTS.variety} · {last ? formatDate(last.date, "en") : d.common.notRecorded}</p>
              <p className="ov-big num"><Money value={last?.modal} /><span className="ov-unit"> / {d.units.quintal}</span></p>
              <p className="meta">{d.today.notAnOffer}</p>
            </div>
            <div className={`ov-tri-col dye-${dyeForPath("/app/money")}`}>
              <p className="ov-tri-k"><Status tone="none">{o.sample}</Status> {o.money}</p>
              <p className="stamp">{seasonName ? lt(seasonName.name, "en") : ""}</p>
              <p className="ov-big num"><Money value={m.net} /></p>
              <p className="meta">{d.today.actualNet}</p>
            </div>
          </div>
        </div>
      </section>

      <section className="v2-cta dye-turmeric" aria-labelledby="ov-cta">
        <div className="v2-in">
          <p className="v2-eyebrow">{d.pub2.ctaEyebrow}</p>
          <SplitReveal className="v2-mega" id="ov-cta">{d.pub.ctaTitle}</SplitReveal>
          <p className="v2-lede v2-lede-ink">{d.pub2.ctaBody}</p>
          <div className="v2-ctas">
            <TactileButton variant="primary" size="lg" magnetic href="/app/today">{d.pub2.openDemo}<ArrowUpRight aria-hidden /></TactileButton>
            <TactileButton variant="secondary" size="lg" href="/features">{d.nav.features}</TactileButton>
          </div>
        </div>
      </section>
    </div>
  );
}
