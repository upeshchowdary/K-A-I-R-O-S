"use client";
/**
 * Pinned stage: the Krishna delta as a white relief model on the right, the copy on the left. Scrolling tells
 * the land in four steps (relief → satellite → vegetation → names); the hero copy leaves first, then one step
 * caption at a time takes its place. Without full motion the stage is not pinned and every step is listed.
 */
import { useEffect, useRef, type ReactNode } from "react";
import { ArrowDown } from "lucide-react";
import { ScrollTrigger } from "gsap/ScrollTrigger";
import { useMotion } from "@/components/layout/Prefs";
import { useI18n } from "@/lib/i18n";
import { DeltaTerrain } from "./DeltaTerrain";
import { SplitReveal } from "./motion";

const STEP_AT = [0.08, 0.3, 0.55, 0.78];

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
      trigger: el, start: "top top", end: "bottom bottom",
      onUpdate: (s) => {
        progress.current = s.progress;
        const node = stage.current;
        if (!node) return;
        node.style.setProperty("--p", s.progress.toFixed(4));
        const sticky = getComputedStyle(node).position === "sticky";
        node.querySelector(".v2-ctas")?.toggleAttribute("inert", s.progress > 0.12 && sticky);
        let cur = -1;
        STEP_AT.forEach((a, i) => { if (s.progress >= a) cur = i; });
        node.dataset.step = String(cur);
        node.querySelectorAll<HTMLElement>(".v2-step").forEach((n, i) => n.toggleAttribute("data-on", i === cur));
      },
    });
    const raf = requestAnimationFrame(() => ScrollTrigger.refresh());
    const node = stage.current;
    return () => { cancelAnimationFrame(raf); st.kill(); node?.style.removeProperty("--p"); node?.querySelector(".v2-ctas")?.removeAttribute("inert"); };
  }, [pref]);
  return (
    <section ref={section} className="v2-hero" data-hero={hero || undefined} aria-labelledby={id}>
      <div ref={stage} className="v2-hero-stage" data-step="-1">
        <DeltaTerrain progress={progress} className="v2-hero-land" fallbackAlt={p2.heroAlt} />
        <div className="v2-hero-copy">
          <p className="v2-stamp">{stamp}</p>
          <SplitReveal as={level} id={id} onLoad={hero} className="v2-display">{heading}</SplitReveal>
          <p className="v2-lede">{lede}</p>
          {actions && <div className="v2-ctas">{actions}</div>}
        </div>
        <ol className="v2-steps" aria-label={p2.loopStepsTitle}>
          {p2.relief.map((s, i) => (
            <li key={s.t} className="v2-step">
              <span className="v2-step-n" aria-hidden>{String(i + 1).padStart(2, "0")}</span>
              <h3 className="v2-step-t">{s.t}</h3>
              <p className="v2-step-b">{s.b}</p>
            </li>
          ))}
        </ol>
        <div className="v2-step-rail" aria-hidden>{STEP_AT.map((a) => <i key={a} />)}</div>
        <p className="v2-cap">{p2.reliefCaption}</p>
        {next && <a href={next} className="v2-scroll" aria-label={p2.scroll}><span>{p2.scroll}</span><ArrowDown aria-hidden /></a>}
      </div>
    </section>
  );
}
