"use client";
/**
 * Overview (/) after the photographic film: the rest of the season as one ruled list (chapters 04–10 of
 * the copy deck, each opening its part of the workspace), the product on one ruled page (live weather
 * beside sample market and money figures), then the close. White ground, styles in styles/v2.css.
 */
import Link from "next/link";
import { useState } from "react";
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
import { SplitReveal, useCursorPreview, useRefreshOnFonts, useTouchMotion } from "./v2/motion";
import { CONTOURS, CONTOUR_VIEW } from "./v2/contours.generated";
import "@/styles/v2.css";

/** the season after the film: copy-deck chapter → the workspace page its call to action opens */
/** the season after the film: copy-deck chapter → the workspace page its call to action opens, and the screen
 *  shown beside the cursor on hover (captured from the demo by scripts/capture-product.mjs) */
const SEASON: Array<{ id: string; href: string; prev: string; note?: boolean }> = [
  { id: "ch04", href: "/app/farm", prev: "farm" },
  { id: "ch05", href: "/app/maps", prev: "field" },
  { id: "ch06", href: "/app/farm/scenarios", prev: "scenarios" },
  { id: "ch07", href: "/app/inputs/documents", prev: "documents", note: true },
  { id: "ch08", href: "/app/inputs/quotes", prev: "quotes" },
  { id: "ch09", href: "/app/markets", prev: "market" },
  { id: "ch10", href: "/app/money", prev: "river" },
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
  const { box: prevBox, img: prev, show: showPrev } = useCursorPreview();
  const [armed, setArmed] = useState(false);
  useRefreshOnFonts();
  useTouchMotion();

  return (
    <div className="v2 ov-after">
      <section className="ov-season" id="ov-season" tabIndex={-1} aria-labelledby="ov-season-h">
        <div className="v2-in">
          <div className="ov-season-head">
            <div>
              <p className="v2-eyebrow">{o.seasonEyebrow}</p>
              <SplitReveal className="v2-h2" id="ov-season-h">{o.seasonTitle}</SplitReveal>
            </div>
            <p className="v2-lede v2-lede-ink">{o.seasonLede}</p>
          </div>
          <ol className="ov-season-list" onPointerEnter={() => setArmed(true)} onPointerLeave={() => showPrev(null)}>
            {SEASON.map(({ id, href, prev: shot, note }) => {
              const c = deck[id];
              if (!c) return null;
              const [n, name] = c.kicker.split(" · ");
              return (
                <li key={id}>
                  <Link className="ov-row" href={href} onPointerEnter={() => showPrev(shot)} onFocus={() => showPrev(null)}>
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
          <div ref={prevBox} className="v2-preview ov-prev" data-on={prev ? "" : undefined} aria-hidden>
            {armed && SEASON.map(({ prev: shot }) => (
              // eslint-disable-next-line @next/next/no-img-element -- fixed-size decorative preview, already sized webp
              <img key={shot} src={`/story/v2/product/prev-${shot}.webp`} alt="" data-on={prev === shot || undefined} decoding="async" />
            ))}
          </div>
        </div>
      </section>

      <section className="ov-product" aria-labelledby="ov-product-h">
        <div className="v2-in">
          <div className="ov-season-head">
            <div>
              <p className="v2-eyebrow">{o.productEyebrow}</p>
              <SplitReveal className="v2-h2" id="ov-product-h">{o.productTitle}</SplitReveal>
            </div>
            <p className="v2-lede v2-lede-ink">{o.productLede}</p>
          </div>
          <figure className="ov-shots">
            <div className="ov-shots-stage">
            <picture className="ov-shots-bg">
              <source type="image/avif" srcSet="/story/v2/terraces-960.avif 960w, /story/v2/terraces-1600.avif 1600w, /story/v2/terraces-2560.avif 2560w" sizes="100vw" />
              <img src="/story/v2/terraces-1600.webp" srcSet="/story/v2/terraces-960.webp 960w, /story/v2/terraces-1600.webp 1600w, /story/v2/terraces-2560.webp 2560w" sizes="100vw" alt="" loading="lazy" decoding="async" />
            </picture>
            <div className="ov-shot-desk">
              <picture>
                <source type="image/avif" srcSet="/story/v2/product/money-1280.avif 1280w, /story/v2/product/money-2560.avif 2560w" sizes="(min-width: 1440px) 1180px, 86vw" />
                <img src="/story/v2/product/money-1280.webp" srcSet="/story/v2/product/money-1280.webp 1280w, /story/v2/product/money-2560.webp 2560w" sizes="(min-width: 1440px) 1180px, 86vw" width={1440} height={900} alt={o.productMoneyAlt} loading="lazy" decoding="async" />
              </picture>
            </div>
            <div className="ov-shot-phone">
              <picture>
                <source type="image/avif" srcSet="/story/v2/product/today-phone-600.avif 600w, /story/v2/product/today-phone-1170.avif 1170w" sizes="(min-width: 768px) 300px, 46vw" />
                <img src="/story/v2/product/today-phone-600.webp" srcSet="/story/v2/product/today-phone-600.webp 600w, /story/v2/product/today-phone-1170.webp 1170w" sizes="(min-width: 768px) 300px, 46vw" width={390} height={844} alt={o.productTodayAlt} loading="lazy" decoding="async" />
              </picture>
            </div>
            </div>
            <figcaption className="meta ov-shots-cap">{o.productCaption}</figcaption>
          </figure>
        </div>
      </section>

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

      <section className="v2-cta v2-cta-deep" aria-labelledby="ov-cta">
        <svg className="v2-cta-lines" viewBox={CONTOUR_VIEW} preserveAspectRatio="xMidYMid slice" aria-hidden>{CONTOURS.map((d, i) => <path key={i} d={d} />)}</svg>
        <div className="v2-in">
          <p className="v2-eyebrow">{d.pub2.ctaEyebrow}</p>
          <SplitReveal className="v2-mega" id="ov-cta">{d.pub.ctaTitle}</SplitReveal>
          <p className="v2-lede v2-lede-ink">{d.pub2.ctaBody}</p>
          <div className="v2-ctas">
            <TactileButton variant="primary" size="lg" href="/app/today">{d.pub2.openDemo}<ArrowUpRight aria-hidden /></TactileButton>
            <TactileButton variant="secondary" size="lg" href="/features">{d.nav.features}</TactileButton>
          </div>
        </div>
      </section>
    </div>
  );
}
