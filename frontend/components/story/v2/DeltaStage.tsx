"use client";
/**
 * Pinned stage: the Krishna delta as a white relief model on the right, the copy on the left. Scrolling tells
 * the land in four steps (relief → satellite → vegetation → names); the hero copy leaves first, then one step
 * caption at a time takes its place. Without full motion the stage is not pinned and every step is listed.
 */
import dynamic from "next/dynamic";
import { useEffect, useRef, type ReactNode } from "react";
import { ArrowDown } from "lucide-react";
import { ScrollTrigger } from "gsap/ScrollTrigger";
import { useMotion } from "@/components/layout/Prefs";
import { site } from "@/lib/i18n/site";
import { SplitReveal } from "./motion";

/** The 3D engine is most of this page's weight. The words and the satellite photograph are there without it; the model takes the photograph's place when it has arrived. */
const DeltaTerrain = dynamic(() => import("./DeltaTerrain").then((m) => m.DeltaTerrain), { ssr: false, loading: () => (
  // eslint-disable-next-line @next/next/no-img-element
  <div className="dt v2-hero-land"><img src="/story/v2/land-rgb-900.avif" alt={site.pub2.heroAlt} className="dt-fallback" /></div>
) });

const STEP_AT = [0.08, 0.3, 0.55, 0.78];

export function DeltaStage({ heading, lede, actions, level = "h1", id, next, hero = false }: {
  heading: string; lede: string; actions?: ReactNode; level?: "h1" | "h2"; id: string; next?: string; hero?: boolean;
}) {
  const p2 = site.pub2;
  const pref = useMotion();
  const section = useRef<HTMLElement>(null);
  const stage = useRef<HTMLDivElement>(null);
  const progress = useRef(0);
  useEffect(() => {
    const el = section.current;
    if (!el || pref !== "full") return;
    // what the scroll moves, found once: nothing is asked of the page while it scrolls
    const land = stage.current, moved = land ? [...land.querySelectorAll<HTMLElement>(".v2-hero-copy, .v2-step-rail, .v2-scroll")] : [], buttons = land?.querySelector(".v2-ctas"), steps = land ? [...land.querySelectorAll<HTMLElement>(".v2-step")] : [];
    let sticky = true, was = -2, away = false;
    const st = ScrollTrigger.create({
      trigger: el, start: "top top", end: "bottom bottom",
      onRefresh: () => { sticky = !!land && getComputedStyle(land).position === "sticky"; },
      onUpdate: (s) => {
        progress.current = s.progress;
        if (!land) return;
        for (const n of moved) n.style.setProperty("--p", s.progress.toFixed(4));
        const gone = s.progress > 0.12 && sticky; if (gone !== away) { away = gone; buttons?.toggleAttribute("inert", gone); }
        let cur = -1;
        STEP_AT.forEach((a, i) => { if (s.progress >= a) cur = i; });
        if (cur === was) return; was = cur;
        land.dataset.step = String(cur);
        steps.forEach((n, i) => n.toggleAttribute("data-on", i === cur));
      },
    });
    const raf = requestAnimationFrame(() => ScrollTrigger.refresh());
    return () => { cancelAnimationFrame(raf); st.kill(); for (const n of moved) n.style.removeProperty("--p"); buttons?.removeAttribute("inert"); };
  }, [pref]);
  return (
    <section ref={section} className="v2-hero" data-rest="0 0.19 0.505 0.72 0.93" data-hero={hero || undefined} aria-labelledby={id}>
      <div ref={stage} className="v2-hero-stage" data-step="-1">
        <DeltaTerrain progress={progress} className="v2-hero-land" fallbackAlt={p2.heroAlt} />
        <div className="v2-hero-copy">
          <SplitReveal as={level} id={id} onLoad={hero} className="v2-display">{heading}</SplitReveal>
          <p className="v2-lede">{lede}</p>
          {actions && <div className="v2-ctas">{actions}</div>}
        </div>
        <ol className="v2-steps" aria-label={p2.loopStepsTitle}>
          {p2.relief.map((s) => (
            <li key={s.t} className="v2-step">
              <h2 className="v2-step-t">{s.t}</h2>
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
