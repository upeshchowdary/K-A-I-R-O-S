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
import { Foot } from "@/grain/Foot";
import { Header } from "@/grain/Header";
import { useRest } from "@/grain/lib/rest";
import { useMotion } from "@/components/layout/Prefs";
import { SmoothScroll, TactileButton } from "@/components/ui/MotionPrimitives";
import { SEASON, rupee } from "@/grain/lib/facts";
import { fmt } from "@/lib/i18n/fmt";
import { site as d } from "@/lib/i18n/site";
import { FEATURE_GROUPS, FEATURE_ENTRY, ROUTE_BY_ID, type FeatureId } from "@/lib/route-map";
import { DeltaStage } from "./v2/DeltaStage";
import { ProductPlate, RevealImage, ScrubWords, SplitReveal, Tilt, useCursorPreview, useRefreshOnFonts, useTouchMotion } from "./v2/motion";

type Group = keyof typeof FEATURE_GROUPS;
const GROUPS: Group[] = ["observe", "decide", "act", "verify"];
const PHOTO: Record<Group, { src: string; srcSet: string }> = {
  observe: { src: "/story/v2/land-rgb-1500.avif", srcSet: "/story/v2/land-rgb-900.avif 900w, /story/v2/land-rgb-1500.avif 1500w" },
  decide: { src: "/grain/market/standing.webp", srcSet: "/grain/market/standing.webp 1600w" },
  act: { src: "/story/v2/seedlings-1600.webp", srcSet: "/story/v2/seedlings-960.webp 960w, /story/v2/seedlings-1600.webp 1600w, /story/v2/seedlings-2560.webp 2560w" },
  verify: { src: "/story/v2/dropleaf-1600.webp", srcSet: "/story/v2/dropleaf-960.webp 960w, /story/v2/dropleaf-1600.webp 1600w, /story/v2/dropleaf-2560.webp 2560w" },
};

export function FeaturesPage() {
  const p2 = d.pub2;
  const pref = useMotion();
  const { box: previewBox, img: previewImg, show: showPreview } = useCursorPreview();
  useRefreshOnFonts();
  useRest();
  useTouchMotion();

  const meta = (f: FeatureId) => (f === "MAPS" ? d.features.MAPS : d.features[f]);
  const tryText = (f: FeatureId) => (f === "F07" ? fmt(d.pub.try.F07, { rev: rupee(SEASON.sold), net: rupee(SEASON.kept) }) : d.pub.try[f]);
  const href = (f: FeatureId) => (f === "MAPS" ? "/app/maps" : ROUTE_BY_ID[FEATURE_ENTRY[f]].path);
  const items = (g: Group): FeatureId[] => [...FEATURE_GROUPS[g], ...(g === "observe" ? (["MAPS"] as FeatureId[]) : [])];
  const all = GROUPS.flatMap((g) => items(g).map((f) => ({ f, g })));

  return (
    <div className="v2" data-motion-live={pref === "full" || undefined}>
      <SmoothScroll />
      <Header />
      <main id="main">
        {/* 1 — hero: the land, measured */}
        <DeltaStage
          hero id="v2-h1" level="h1" next="#statement" heading={p2.heroTitle} lede={p2.heroLede}
          actions={<>
            <TactileButton variant="primary" size="lg" href="/sign-in">{p2.openDemo}<ArrowUpRight aria-hidden /></TactileButton>
            <TactileButton variant="secondary" size="lg" href="#loop">{p2.howItWorks}</TactileButton>
          </>}
        />

        {/* 2 — statement */}
        <section id="statement" className="v2-statement">
          <div className="v2-in">
            <ScrubWords className="v2-say">{p2.statement}</ScrubWords>
          </div>
        </section>

        {/* 3 — the loop, as stacked panels */}
        <section id="loop" className="v2-loop" aria-labelledby="loop-h">
          <div className="v2-in v2-loop-head">
            <SplitReveal className="v2-h2" id="loop-h">{p2.loopTitle}</SplitReveal>
            <p className="v2-lede v2-lede-ink">{p2.loopLede}</p>
          </div>
          <ol className="v2-stack">
            {GROUPS.map((g, i) => (
              <li key={g} className="v2-panel" style={{ ["--i" as string]: i }}>
                <article className="v2-panel-in" aria-labelledby={`pn-${g}`}>
                  <div className="v2-panel-copy">
                    <h3 id={`pn-${g}`} className="v2-panel-h">{d.features.groups[g]}</h3>
                    <p className="v2-panel-lede">{d.pub.groupIntro[g]}</p>
                    <ul className="v2-panel-list">
                      {items(g).map((f) => (
                        <li key={f}>
                          <Link href={href(f)}>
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
                <SplitReveal className="v2-h2" id="ix-h">{p2.indexTitle}</SplitReveal>
              </div>
            </div>
            <ol className="v2-ix" onPointerLeave={() => showPreview(null)}>
              {all.map(({ f, g }) => (
                <li key={f}>
                  <Link href={href(f)} className="v2-ix-row" onPointerEnter={() => showPreview(PHOTO[g].src)} onFocus={() => showPreview(null)}>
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
              <SplitReveal className="v2-h2 v2-h2-light" id="ev-h">{p2.evidenceTitle}</SplitReveal>
              <ol className="v2-rules">
                {d.pub.evidence.map((e) => <li key={e}>{e}</li>)}
              </ol>
            </div>
          </div>
        </section>

        {/* 6 — close */}
        <section className="v2-cta" aria-labelledby="cta-h">
          <div className="v2-in">
            <SplitReveal className="v2-mega" id="cta-h">{d.pub.ctaTitle}</SplitReveal>
            <p className="v2-lede v2-lede-ink">{p2.ctaBody}</p>
            <div className="v2-ctas">
              <TactileButton variant="primary" size="lg" href="/sign-in">{p2.openDemo}<ArrowUpRight aria-hidden /></TactileButton>
              <TactileButton variant="secondary" size="lg" href="/about">{d.nav.about}</TactileButton>
            </div>
            <ProductPlate />
          </div>
        </section>
      </main>
      <Foot here="/features" credits={d.pub2.credits} />
    </div>
  );
}
