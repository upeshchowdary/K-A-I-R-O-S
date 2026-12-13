"use client";
/**
 * /features — "The Almanac" (redesign 2026-12-12). One idea per section:
 * 1 a sticky hero where the real Krishna delta tilts, draws contours and turns to NDVI as you scroll,
 * 2 a statement that fills in word by word, 3 four stacked sticky panels (Observe / Decide / Act / Verify),
 * 4 an index of every capability with a cursor-following photo, 5 evidence rules beside a floating specimen,
 * 6 the closing call to action. Scroll direction is never changed; all copy is readable without scripts.
 */
import Link from "next/link";
import { ArrowUpRight } from "lucide-react";
import { PublicHeader } from "@/components/layout/PublicHeader";
import { useMotion } from "@/components/layout/Prefs";
import { SmoothScroll, TactileButton } from "@/components/ui/MotionPrimitives";
import { useI18n, fmt } from "@/lib/i18n";
import { useMargin, useReportingSeason } from "@/lib/data";
import { formatMoney } from "@/lib/format";
import { FEATURE_GROUPS, FEATURE_ENTRY, ROUTE_BY_ID, type FeatureId } from "@/lib/route-map";
import { DeltaStage } from "./v2/DeltaStage";
import { RevealImage, ScrubWords, SplitReveal, Tilt, useCursorPreview, useRefreshOnFonts, useTouchMotion } from "./v2/motion";
import { SiteFooter } from "./v2/SiteFooter";
import "@/styles/v2.css";

type Group = keyof typeof FEATURE_GROUPS;
const GROUPS: Group[] = ["observe", "decide", "act", "verify"];
const PHOTO: Record<Group, { src: string; srcSet: string }> = {
  observe: { src: "/story/v2/sentinel-rgb.webp", srcSet: "/story/v2/sentinel-rgb.webp 1600w" },
  decide: { src: "/story/v2/terraces-1600.webp", srcSet: "/story/v2/terraces-960.webp 960w, /story/v2/terraces-1600.webp 1600w, /story/v2/terraces-2560.webp 2560w" },
  act: { src: "/story/v2/seedlings-1600.webp", srcSet: "/story/v2/seedlings-960.webp 960w, /story/v2/seedlings-1600.webp 1600w, /story/v2/seedlings-2560.webp 2560w" },
  verify: { src: "/story/v2/dropleaf-1600.webp", srcSet: "/story/v2/dropleaf-960.webp 960w, /story/v2/dropleaf-1600.webp 1600w, /story/v2/dropleaf-2560.webp 2560w" },
};

export function FeaturesPage() {
  const { d, locale } = useI18n();
  const p2 = d.pub2;
  const pref = useMotion();
  const season = useReportingSeason();
  const m = useMargin(season).data!;
  const { box: previewBox, img: previewImg, show: showPreview } = useCursorPreview();
  useRefreshOnFonts();
  useTouchMotion();

  const meta = (f: FeatureId) => (f === "MAPS" ? d.features.MAPS : d.features[f]);
  const tryText = (f: FeatureId) => (f === "F07" ? fmt(d.pub.try.F07, { rev: formatMoney(m.revenue, locale), net: formatMoney(m.net, locale) }) : d.pub.try[f]);
  const href = (f: FeatureId) => (f === "MAPS" ? "/app/maps" : ROUTE_BY_ID[FEATURE_ENTRY[f]].path);
  const items = (g: Group): FeatureId[] => [...FEATURE_GROUPS[g], ...(g === "observe" ? (["MAPS"] as FeatureId[]) : [])];
  const all = GROUPS.flatMap((g) => items(g).map((f) => ({ f, g })));

  return (
    <div className="v2" data-motion-live={pref === "full" || undefined}>
      <SmoothScroll />
      <PublicHeader overlay />
      <main id="main">
        {/* 1 — hero: the land, measured */}
        <DeltaStage
          hero id="v2-h1" level="h1" next="#statement" stamp={p2.stamp} heading={p2.heroTitle} lede={p2.heroLede}
          actions={<>
            <TactileButton variant="light" size="lg" magnetic href="/demo/start">{p2.openDemo}<ArrowUpRight aria-hidden /></TactileButton>
            <TactileButton variant="ghost-light" size="lg" href="#loop">{p2.howItWorks}</TactileButton>
          </>}
        />

        {/* 2 — statement */}
        <section id="statement" className="v2-statement">
          <div className="v2-in">
            <p className="v2-eyebrow">{d.pub.featuresEyebrow}</p>
            <ScrubWords className="v2-say">{p2.statement}</ScrubWords>
          </div>
        </section>

        {/* 3 — the loop, as stacked panels */}
        <section id="loop" className="v2-loop" aria-labelledby="loop-h">
          <div className="v2-in v2-loop-head">
            <p className="v2-eyebrow">{p2.loopEyebrow}</p>
            <SplitReveal className="v2-h2" id="loop-h">{p2.loopTitle}</SplitReveal>
            <p className="v2-lede v2-lede-ink">{p2.loopLede}</p>
          </div>
          <ol className="v2-stack">
            {GROUPS.map((g, i) => (
              <li key={g} className="v2-panel" style={{ ["--i" as string]: i }}>
                <article className="v2-panel-in" aria-labelledby={`pn-${g}`}>
                  <div className="v2-panel-copy">
                    <p className="v2-num">{String(i + 1).padStart(2, "0")} <span>/ 04</span></p>
                    <h3 id={`pn-${g}`} className="v2-panel-h">{d.features.groups[g]}</h3>
                    <p className="v2-panel-lede">{d.pub.groupIntro[g]}</p>
                    <ul className="v2-panel-list">
                      {items(g).map((f) => (
                        <li key={f}>
                          <Link href={href(f)}>
                            <span className="v2-code">{f === "MAPS" ? "MAP" : f}</span>
                            <span className="v2-pl-name">{meta(f).name}</span>
                            <ArrowUpRight aria-hidden className="v2-go" />
                          </Link>
                        </li>
                      ))}
                    </ul>
                  </div>
                  <RevealImage className="v2-panel-img" src={PHOTO[g].src} srcSet={PHOTO[g].srcSet} sizes="(min-width: 1024px) 50vw, 100vw" alt={p2.stackAlt[g]} />
                </article>
              </li>
            ))}
          </ol>
        </section>

        {/* 4 — index of every capability */}
        <section className="v2-index" aria-labelledby="ix-h">
          <div className="v2-in">
            <div className="v2-index-head">
              <div>
                <p className="v2-eyebrow">{p2.indexEyebrow}</p>
                <SplitReveal className="v2-h2" id="ix-h">{p2.indexTitle}</SplitReveal>
              </div>
              <p className="v2-note">{p2.indexNote}</p>
            </div>
            <ol className="v2-ix" onPointerLeave={() => showPreview(null)}>
              {all.map(({ f, g }, i) => (
                <li key={f}>
                  <Link href={href(f)} className="v2-ix-row" onPointerEnter={() => showPreview(PHOTO[g].src)} onFocus={() => showPreview(null)}>
                    <span className="v2-ix-n">{String(i + 1).padStart(2, "0")}</span>
                    <span className="v2-ix-name">{meta(f).name}</span>
                    <span className="v2-ix-desc">{tryText(f)}</span>
                    <span className="v2-ix-g">{d.features.groups[g]}</span>
                    <ArrowUpRight aria-hidden className="v2-go" />
                  </Link>
                </li>
              ))}
            </ol>
          </div>
          <div ref={previewBox} className="v2-preview" data-on={previewImg ? "" : undefined} aria-hidden>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            {previewImg && <img src={previewImg} alt="" />}
          </div>
        </section>

        {/* 5 — evidence and limits */}
        <section className="v2-evidence" aria-labelledby="ev-h">
          <div className="v2-in v2-evidence-grid">
            <Tilt className="v2-specimen">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src="/story/v2/drop-1600.webp" srcSet="/story/v2/drop-900.webp 900w, /story/v2/drop-1600.webp 1600w" sizes="(min-width: 1024px) 44vw, 90vw" alt={p2.stackAlt.verify} loading="lazy" />
            </Tilt>
            <div>
              <p className="v2-eyebrow v2-eyebrow-light">{p2.evidenceEyebrow}</p>
              <SplitReveal className="v2-h2 v2-h2-light" id="ev-h">{p2.evidenceTitle}</SplitReveal>
              <ol className="v2-rules">
                {d.pub.evidence.map((e) => <li key={e}>{e}</li>)}
              </ol>
              <dl className="v2-facts">
                {p2.facts.map(([k, v]) => <div key={k}><dt>{k}</dt><dd>{v}</dd></div>)}
              </dl>
            </div>
          </div>
        </section>

        {/* 6 — close */}
        <section className="v2-cta" aria-labelledby="cta-h">
          <div className="v2-in">
            <p className="v2-eyebrow">{p2.ctaEyebrow}</p>
            <SplitReveal className="v2-mega" id="cta-h">{d.pub.ctaTitle}</SplitReveal>
            <p className="v2-lede v2-lede-ink">{p2.ctaBody}</p>
            <div className="v2-ctas">
              <TactileButton variant="primary" size="lg" magnetic href="/demo/start">{p2.openDemo}<ArrowUpRight aria-hidden /></TactileButton>
              <TactileButton variant="secondary" size="lg" href="/about">{d.nav.about}</TactileButton>
            </div>
          </div>
        </section>
      </main>
      <SiteFooter />
    </div>
  );
}
