"use client";
/**
 * /about — "The Almanac" (redesign 2026-12-12): editorial hero with a photograph, the ten-step loop beside a
 * sticky heading, what the demo is and is not, privacy, close.
 */
import { ArrowUpRight } from "lucide-react";
import { Foot } from "@/grain/Foot";
import { Header } from "@/grain/Header";
import { SmoothScroll, TactileButton } from "@/components/ui/MotionPrimitives";
import { site as d } from "@/lib/i18n/site";
import { ProductPlate, RevealImage, ScrubWords, SplitReveal, useRefreshOnFonts, useTouchMotion } from "./v2/motion";

export function AboutPage() {
  const p = d.pub;
  useRefreshOnFonts();
  useTouchMotion();

  return (
    <div className="v2">
      <SmoothScroll />
      <Header />
      <main id="main">
        <section className="ab-hero">
          <div className="v2-in ab-hero-grid">
            <div>
              <SplitReveal as="h1" onLoad className="v2-mega ab-h1">{p.aboutTitle}</SplitReveal>
              <p className="v2-lede v2-lede-ink">{p.aboutIntro}</p>
            </div>
            <RevealImage className="ab-hero-img" priority src="/grain/dawn/tall.webp" srcSet="/grain/dawn/tall.webp 864w" sizes="(min-width: 1024px) 40vw, 100vw" alt={d.pub2.stackAlt.dawn} />
          </div>
        </section>

        <section className="ab-loop" aria-labelledby="ab-loop-h">
          <div className="v2-in ab-loop-grid">
            <div className="ab-loop-side">
              <SplitReveal className="v2-h2" id="ab-loop-h">{p.loopTitle}</SplitReveal>
              <p className="v2-lede v2-lede-ink">{p.loopIntro}</p>
            </div>
            <div className="ab-steps-wrap">
              <ol className="ab-steps">
                {p.loop.map(([title, body], i) => (
                  <li key={title}>
                    <span className="ab-n">{String(i + 1).padStart(2, "0")}</span>
                    <div>
                      <h3>{title}</h3>
                      <p>{body}</p>
                    </div>
                  </li>
                ))}
              </ol>
            </div>
          </div>
        </section>

        <section className="ab-isnt" aria-label={`${p.isTitle} / ${p.isntTitle}`}>
          <div className="v2-in ab-isnt-grid">
            <div className="ab-card ab-card-light">
              <h2>{p.isTitle}</h2>
              <ul>{p.is.map((x) => <li key={x}>{x}</li>)}</ul>
            </div>
            <div className="ab-card ab-card-dark">
              <h2>{p.isntTitle}</h2>
              <ul>{p.isnt.map((x) => <li key={x}>{x}</li>)}</ul>
            </div>
          </div>
        </section>

        <section className="v2-statement ab-privacy" aria-labelledby="ab-priv">
          <div className="v2-in">
            <h2 className="ab-priv-h" id="ab-priv">{p.privacyTitle}</h2>
            <ScrubWords className="v2-say">{p.privacy}</ScrubWords>
          </div>
        </section>

        <section className="v2-cta" aria-labelledby="ab-cta">
          <div className="v2-in">
            <SplitReveal className="v2-mega" id="ab-cta">{p.ctaTitle}</SplitReveal>
            <p className="v2-lede v2-lede-ink">{d.pub2.ctaBody}</p>
            <div className="v2-ctas">
              <TactileButton variant="primary" size="lg" href="/sign-in">{d.pub2.openDemo}<ArrowUpRight aria-hidden /></TactileButton>
              <TactileButton variant="secondary" size="lg" href="/features">{d.nav.features}</TactileButton>
            </div>
            <ProductPlate />
          </div>
        </section>
      </main>
      <Foot here="/about" credits={d.pub2.credits} />
    </div>
  );
}
