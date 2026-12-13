"use client";
/** Sticky stage: the real Krishna delta tilts, draws contours and turns to NDVI as the section scrolls past. */
import { useEffect, useRef, type ReactNode } from "react";
import { ArrowDown } from "lucide-react";
import { ScrollTrigger } from "gsap/ScrollTrigger";
import { useMotion } from "@/components/layout/Prefs";
import { useI18n } from "@/lib/i18n";
import { DeltaTerrain } from "./DeltaTerrain";
import { SplitReveal } from "./motion";

export function DeltaStage({ heading, stamp, lede, actions, level = "h1", id, next, hero = false }: {
  heading: string; stamp: string; lede: string; actions?: ReactNode; level?: "h1" | "h2"; id: string; next?: string; hero?: boolean;
}) {
  const { d } = useI18n();
  const p2 = d.pub2;
  const pref = useMotion();
  const section = useRef<HTMLElement>(null);
  const stage = useRef<HTMLDivElement>(null);
  const progress = useRef(0);
  useEffect(() => {
    const el = section.current;
    if (!el || pref !== "full") return;
    const st = ScrollTrigger.create({
      trigger: el, start: hero ? "top top" : "top 30%", end: "bottom bottom",
      onUpdate: (s) => {
        progress.current = s.progress;
        const node = stage.current;
        if (!node) return;
        node.style.setProperty("--p", s.progress.toFixed(4));
        // faded calls to action must not take taps (only where the stage is sticky and the copy does fade)
        node.querySelector(".v2-ctas")?.toggleAttribute("inert", s.progress > 0.34 && getComputedStyle(node).position === "sticky");
      },
    });
    // the sticky ranges depend on <html data-motion>, which is applied after the first paint
    const raf = requestAnimationFrame(() => ScrollTrigger.refresh());
    const node = stage.current;
    return () => { cancelAnimationFrame(raf); st.kill(); node?.style.removeProperty("--p"); node?.querySelector(".v2-ctas")?.removeAttribute("inert"); };
  }, [pref, hero]);
  return (
    <section ref={section} className="v2-hero" data-hero={hero || undefined} aria-labelledby={id}>
      <div ref={stage} className="v2-hero-stage">
        <DeltaTerrain progress={progress} className="v2-hero-land" fallbackAlt={p2.heroAlt} />
        <div className="v2-hero-copy">
          <p className="v2-stamp">{stamp}</p>
          <SplitReveal as={level} id={id} onLoad={hero} className="v2-display">{heading}</SplitReveal>
          <p className="v2-lede">{lede}</p>
          {actions && <div className="v2-ctas">{actions}</div>}
        </div>
        <div className="v2-hero-caps">
          <p className="v2-cap v2-cap-a">{p2.heroCaption}</p>
          <p className="v2-cap v2-cap-b">{p2.heroNdvi}</p>
        </div>
        {next && <a href={next} className="v2-scroll" aria-label={p2.scroll}><span>{p2.scroll}</span><ArrowDown aria-hidden /></a>}
      </div>
    </section>
  );
}
