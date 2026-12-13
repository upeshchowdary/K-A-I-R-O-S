"use client";
/**
 * /about — "The Almanac" (redesign 2026-12-12): editorial hero with a photograph, the ten-step loop beside a
 * sticky heading with a contour line drawn by scroll, what the demo is and is not, privacy, close.
 */
import { useEffect, useRef } from "react";
import { ArrowUpRight } from "lucide-react";
import { gsap } from "gsap";
import { ScrollTrigger } from "gsap/ScrollTrigger";
import { PublicHeader } from "@/components/layout/PublicHeader";
import { useMotion } from "@/components/layout/Prefs";
import { SmoothScroll, TactileButton } from "@/components/ui/MotionPrimitives";
import { useI18n } from "@/lib/i18n";
import { RevealImage, ScrubWords, SplitReveal, useRefreshOnFonts, useTouchMotion } from "./v2/motion";
import { SiteFooter } from "./v2/SiteFooter";
import "@/styles/v2.css";

gsap.registerPlugin(ScrollTrigger);

export function AboutPage() {
  const { d } = useI18n();
  const p = d.pub;
  const pref = useMotion();
  const loop = useRef<HTMLElement>(null);
  const path = useRef<SVGPathElement>(null);
  useRefreshOnFonts();
  useTouchMotion();

  // contour line drawn by scroll alongside the ten steps
  useEffect(() => {
    const el = path.current;
    if (!el || !loop.current || pref !== "full") return;
    const len = el.getTotalLength();
    gsap.set(el, { strokeDasharray: len, strokeDashoffset: len });
    const tw = gsap.to(el, { strokeDashoffset: 0, ease: "none", scrollTrigger: { trigger: loop.current, start: "top 60%", end: "bottom 70%", scrub: 0.5 } });
    return () => { tw.scrollTrigger?.kill(); tw.kill(); gsap.set(el, { clearProps: "all" }); };
  }, [pref]);

  return (
    <div className="v2">
      <SmoothScroll />
      <PublicHeader />
      <main id="main">
        <section className="ab-hero">
          <div className="v2-in ab-hero-grid">
            <div>
              <p className="v2-eyebrow">{d.pub2.aboutStamp}</p>
              <SplitReveal as="h1" onLoad className="v2-mega ab-h1">{p.aboutTitle}</SplitReveal>
              <p className="v2-lede v2-lede-ink">{p.aboutIntro}</p>
            </div>
            <RevealImage className="ab-hero-img" priority src="/story/v2/terraces-1600.webp" srcSet="/story/v2/terraces-960.webp 960w, /story/v2/terraces-1600.webp 1600w, /story/v2/terraces-2560.webp 2560w" sizes="(min-width: 1024px) 40vw, 100vw" alt={d.pub2.stackAlt.decide} />
          </div>
        </section>

        <section ref={loop} className="ab-loop" aria-labelledby="ab-loop-h">
          <div className="v2-in ab-loop-grid">
            <div className="ab-loop-side">
              <p className="v2-eyebrow">{d.pub2.loopEyebrow}</p>
              <SplitReveal className="v2-h2" id="ab-loop-h">{p.loopTitle}</SplitReveal>
              <p className="v2-lede v2-lede-ink">{p.loopIntro}</p>
            </div>
            <div className="ab-steps-wrap">
              <svg className="ab-contour" viewBox="0 0 40 1000" preserveAspectRatio="none" aria-hidden>
                <path ref={path} d="M20 0 C 36 80, 4 150, 20 230 S 38 390, 18 470 S 2 640, 22 720 S 36 880, 20 1000" />
              </svg>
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
            <p className="v2-eyebrow" id="ab-priv">{p.privacyTitle}</p>
            <ScrubWords className="v2-say">{p.privacy}</ScrubWords>
          </div>
        </section>

        <section className="v2-cta" aria-labelledby="ab-cta">
          <div className="v2-in">
            <p className="v2-eyebrow">{d.pub2.ctaEyebrow}</p>
            <SplitReveal className="v2-mega" id="ab-cta">{p.ctaTitle}</SplitReveal>
            <p className="v2-lede v2-lede-ink">{d.pub2.ctaBody}</p>
            <div className="v2-ctas">
              <TactileButton variant="primary" size="lg" magnetic href="/demo/start">{d.pub2.openDemo}<ArrowUpRight aria-hidden /></TactileButton>
              <TactileButton variant="secondary" size="lg" href="/features">{d.nav.features}</TactileButton>
            </div>
          </div>
        </section>
      </main>
      <SiteFooter />
    </div>
  );
}
