"use client";
import Link from "next/link";
import dynamic from "next/dynamic";
import { useCallback, useEffect, useRef, useState } from "react";
import { gsap } from "gsap";
import { ScrollTrigger } from "gsap/ScrollTrigger";
import { useGSAP } from "@gsap/react";
import Lenis from "lenis";
import { ArrowDown, Pause, Play, Sparkles } from "lucide-react";
import { PublicHeader } from "@/components/layout/PublicHeader";
import { useI18n } from "@/lib/i18n";
import { useStoryText } from "@/lib/i18n/story";
import { Plate } from "./Plate";
import { world, plateIndex } from "./worldState";
import { useStoryTier } from "./useStoryTier";
import { ChapterHead, Contour, FieldTrace, DecidePreview, SpendPreview, KnowPreview, ActionsPreview, MoneyPreview, FeatureIndex } from "./Chapters";
import { StoryFooter } from "./StoryFooter";
import "@/styles/story.css";

gsap.registerPlugin(ScrollTrigger, useGSAP);
const StoryWorld = dynamic(() => import("./StoryWorld"), { ssr: false });
const CH = ["ch1", "ch2", "ch3", "ch4", "ch5", "ch6", "ch7", "ch8", "ch9"] as const;

export function StoryPage() {
  const { d } = useI18n();
  const t = useStoryText();
  const { tier, reduced } = useStoryTier();
  const root = useRef<HTMLDivElement>(null);
  const worldEl = useRef<HTMLDivElement>(null);
  const [desktop, setDesktop] = useState(false);
  const [worldOn, setWorldOn] = useState(false);     // canvas mounted & first plate decoded
  const [failed, setFailed] = useState(false);
  const [active, setActive] = useState(true);        // a window section is visible & tab visible
  const [paused, setPaused] = useState(false);       // user pause for ongoing decorative motion
  const [current, setCurrent] = useState<(typeof CH)[number]>("ch1");
  const [layer, setLayer] = useState(0);
  const [layoutKey, setLayoutKey] = useState(0);

  const animated = tier !== "static" && !reduced;
  const useWorld = tier === "immersive" && desktop && !failed;

  useEffect(() => {
    const mq = matchMedia("(min-width: 1024px)");
    const on = () => setDesktop(mq.matches);
    on(); mq.addEventListener("change", on);
    let to = 0;
    const onResize = () => { clearTimeout(to); to = window.setTimeout(() => setLayoutKey((k) => k + 1), 220); };
    window.addEventListener("resize", onResize);
    return () => { mq.removeEventListener("change", on); window.removeEventListener("resize", onResize); };
  }, []);

  // world animation flag follows motion + pause
  useEffect(() => { world.animate = animated && !paused; }, [animated, paused]);

  // canvas only renders while a window chapter is on screen and the tab is visible
  useEffect(() => {
    if (!useWorld) return;
    const wins = [...document.querySelectorAll<HTMLElement>("[data-window]")];
    const vis = new Set<Element>();
    const io = new IntersectionObserver((es) => { es.forEach((e) => (e.isIntersecting ? vis.add(e.target) : vis.delete(e.target))); setActive(vis.size > 0 && !document.hidden); }, { rootMargin: "10% 0px" });
    wins.forEach((w) => io.observe(w));
    const onVis = () => setActive(vis.size > 0 && !document.hidden);
    document.addEventListener("visibilitychange", onVis);
    return () => { io.disconnect(); document.removeEventListener("visibilitychange", onVis); };
  }, [useWorld, layoutKey]);

  // chapter rail state
  useEffect(() => {
    const io = new IntersectionObserver((es) => es.forEach((e) => e.isIntersecting && setCurrent(e.target.id as (typeof CH)[number])), { rootMargin: "-45% 0px -50% 0px" });
    CH.forEach((id) => { const el = document.getElementById(id); if (el) io.observe(el); });
    return () => io.disconnect();
  }, [layoutKey]);

  // Lenis: ONE smooth-scroll owner, fine-pointer desktop + full motion only (README GSAP sync)
  useEffect(() => {
    if (!animated || !desktop || !matchMedia("(pointer: fine)").matches) return;
    const lenis = new Lenis({ autoRaf: false });
    lenis.on("scroll", ScrollTrigger.update);
    const tick = (time: number) => lenis.raf(time * 1000);
    gsap.ticker.add(tick);
    gsap.ticker.lagSmoothing(0);
    return () => { gsap.ticker.remove(tick); gsap.ticker.lagSmoothing(500, 33); lenis.destroy(); };
  }, [animated, desktop]);

  // static / reduced: world state set per chapter instantly (no scrubbed camera)
  useEffect(() => {
    if (animated) return;
    const map: Record<string, Partial<typeof world>> = {
      ch1: { a: plateIndex("hero"), b: plateIndex("hero"), mix: 0, dolly: 0, rice: 1, tone: 0, water: 0, grade: 0 },
      ch3: { a: plateIndex("aerial"), b: plateIndex("aerial"), mix: 0, dolly: 0, rice: 0 },
      ch8: { a: plateIndex("water"), b: plateIndex("water"), water: 1, rice: 0.8, tone: 0.15 },
      ch9: { a: plateIndex("harvest"), b: plateIndex("harvest"), water: 0, rice: 1, tone: 1, grade: 1 },
    };
    const s = map[current]; if (s) Object.assign(world, s);
  }, [animated, current]);

  // ---------------------------------------------------------------- the master timeline
  useGSAP(() => {
    if (!animated || !desktop) return;
    const el = root.current!;
    const vh = window.innerHeight;
    const top = (id: string) => (document.getElementById(id)!.getBoundingClientRect().top + window.scrollY) - (el.getBoundingClientRect().top + window.scrollY);
    const h = (id: string) => document.getElementById(id)!.offsetHeight;
    const total = el.offsetHeight - vh;
    const hero = h("ch1") - vh, s3 = top("ch3"), e3 = s3 + h("ch3") - vh, s8 = top("ch8"), s9 = top("ch9");
    Object.assign(world, { a: plateIndex("hero"), b: plateIndex("hero"), mix: 0, dolly: 0, rice: 1, tone: 0, pollen: 0.8, leaves: 0.6, water: 0, mist: 0.6, cloud: 0.35, sun: 0.7, grade: 0 });
    const tl = gsap.timeline({ defaults: { ease: "none" }, scrollTrigger: { trigger: el, start: "top top", end: `+=${total}`, scrub: 0.6, invalidateOnRefresh: false } });
    tl.set({}, {}, total); // timeline length == scroll length (px), positions below are px
    // 01 first light: window expands to full bleed, camera pushes in through the canopy
    tl.fromTo([el.querySelector(".hero-window"), worldEl.current].filter(Boolean), { clipPath: "inset(0% 0% 0% 42% round 0px 0px 0px 28px)" }, { clipPath: "inset(0% 0% 0% 0% round 0px 0px 0px 0px)", duration: hero * 0.55 }, 0);
    // opaque "curtain": the copy panel's right edge tracks the window's left clip edge (same span, same ease),
    // so no translucent slab ever sits over the plate; its text fades a little earlier.
    tl.to(".hero-copy", { xPercent: -100, duration: hero * 0.55 }, 0);
    tl.to(".hero-copy > *", { autoAlpha: 0, duration: hero * 0.28 }, hero * 0.04);
    tl.fromTo(".hero-caption", { autoAlpha: 0, y: 16 }, { autoAlpha: 1, y: 0, duration: hero * 0.2 }, hero * 0.55);
    tl.to(world, { dolly: 0.75, duration: hero }, 0);
    tl.to(".hero-plate img", { scale: 1.06, duration: hero }, 0);
    // 02 (editorial covers the world) → cut to the canopy while hidden
    tl.set(world, { a: plateIndex("canopy"), b: plateIndex("aerial"), mix: 0, dolly: 0, leaves: 0.4 }, top("ch2") + Math.max(0, h("ch2") - vh) / 2);
    // 03 rise from the canopy to the aerial view; physical boundaries become map layers
    const span3 = Math.max(1, e3 - s3);
    tl.to(world, { dolly: 0.9, duration: span3 * 0.25 }, s3 - vh * 0.6);
    tl.to(world, { mix: 1, rice: 0, mist: 0.15, duration: span3 * 0.35 }, s3 + span3 * 0.05);
    tl.to(".ch3-canopy", { autoAlpha: 0, duration: span3 * 0.35 }, s3 + span3 * 0.05);
    tl.fromTo(".trace-ctx polygon", { strokeDashoffset: 1 }, { strokeDashoffset: 0, duration: span3 * 0.2, stagger: { amount: span3 * 0.1 } }, s3 + span3 * 0.38);
    tl.fromTo(".trace-field polygon", { strokeDashoffset: 1 }, { strokeDashoffset: 0, duration: span3 * 0.2 }, s3 + span3 * 0.5);
    tl.fromTo(".trace-field text", { autoAlpha: 0 }, { autoAlpha: 1, duration: span3 * 0.1 }, s3 + span3 * 0.65);
    tl.fromTo(".ch3-card", { autoAlpha: 0, y: 24 }, { autoAlpha: 1, y: 0, duration: span3 * 0.12 }, s3 + span3 * 0.55);
    // 04–07 editorial: cut to the canal water while covered
    tl.set(world, { a: plateIndex("water"), b: plateIndex("harvest"), mix: 0, dolly: 0, rice: 0.85, tone: 0.15, water: 1, mist: 0.2, pollen: 0.5, leaves: 0.3, sun: 0 }, top("ch5"));
    // 08 every rupee: gentle push along the canal; ripples lead into the inset chart
    tl.to(world, { dolly: 0.45, duration: s9 - s8 }, s8 - vh);
    tl.fromTo(".ch8-card", { autoAlpha: 0, y: 28 }, { autoAlpha: 1, y: 0, duration: vh * 0.4 }, s8 - vh * 0.4);
    // 08 → 09 water becomes the golden harvest (same canal, reversed view, evening light)
    tl.to(world, { mix: 1, water: 0, tone: 1, grade: 1, sun: 0.9, pollen: 0.9, leaves: 0.7, mist: 0.3, duration: vh * 0.9 }, s9 - vh * 0.9);
    tl.to(world, { dolly: 0, duration: vh }, s9);
    // ongoing decorative loops (paused offscreen; removed entirely for reduced motion)
    gsap.utils.toArray<HTMLElement>(".float").forEach((f, i) => {
      gsap.to(f, { y: -6 - i * 2, rotation: i === 1 ? 4 : -2, duration: 3 + i * 0.7, ease: "sine.inOut", yoyo: true, repeat: -1, scrollTrigger: { trigger: f, start: "top bottom", end: "bottom top", toggleActions: "play pause resume pause" } });
    });
    gsap.utils.toArray<HTMLElement>(".shadow").forEach((s, i) => gsap.to(s, { scaleX: 0.86, opacity: 0.55, duration: 3 + i * 0.7, ease: "sine.inOut", yoyo: true, repeat: -1 }));
    gsap.utils.toArray<HTMLElement>(".reveal").forEach((r) => gsap.from(r, { y: 22, autoAlpha: 0, duration: 0.6, ease: "power2.out", scrollTrigger: { trigger: r, start: "top 86%", toggleActions: "play none none reverse" } }));
    gsap.utils.toArray<SVGPathElement>(".contour path").forEach((p) => gsap.fromTo(p, { strokeDashoffset: 1 }, { strokeDashoffset: 0, ease: "none", scrollTrigger: { trigger: p, start: "top 90%", end: "top 40%", scrub: true } }));
    gsap.fromTo(".gn-link", { strokeDashoffset: 1 }, { strokeDashoffset: 0, stagger: 0.08, duration: 0.9, ease: "power2.out", scrollTrigger: { trigger: ".group-nodes", start: "top 80%" } });
    const refresh = () => ScrollTrigger.refresh();
    document.fonts?.ready.then(refresh);
    window.addEventListener("load", refresh);
    return () => window.removeEventListener("load", refresh);
  }, { dependencies: [animated, desktop, layoutKey, useWorld], scope: root, revertOnUpdate: true });

  useEffect(() => { if (paused) gsap.globalTimeline.getChildren(true, true, false).forEach((x) => x.repeat() === -1 && x.pause()); else gsap.globalTimeline.getChildren(true, true, false).forEach((x) => x.repeat() === -1 && x.resume()); }, [paused]);

  const onReady = useCallback(() => setWorldOn(true), []);
  const onFail = useCallback(() => { setFailed(true); setWorldOn(false); }, []);

  return (
    <div className="story" data-tier={tier} data-animated={animated || undefined} data-world={worldOn || undefined}>
      <PublicHeader />
      {useWorld && (
        <div ref={worldEl} className="story-world" aria-hidden>
          <StoryWorld active={active && !paused} onFail={onFail} onReady={onReady} />
        </div>
      )}
      <nav className="rail" aria-label={t.rail}>
        <ol>{CH.map((id, i) => <li key={id}><a href={`#${id}`} aria-current={current === id ? "true" : undefined}><span className="rail-n">{String(i + 1).padStart(2, "0")}</span><span className="rail-t">{t.chapters[i]}</span></a></li>)}</ol>
        {animated && <button type="button" className="rail-pause" onClick={() => setPaused((p) => !p)} aria-pressed={paused}>{paused ? <Play aria-hidden width={16} /> : <Pause aria-hidden width={16} />}<span>{paused ? d.prefs.play : d.prefs.pause}</span></button>}
      </nav>

      <main id="main" ref={root} className="story-main">
        {/* 01 — First light */}
        <section id="ch1" className="ch ch-hero" data-window aria-labelledby="ch1-h">
          <div className="hero-stick">
            <div className="hero-window"><Plate plate="hero" portrait="heroPortrait" priority sizes="(min-width: 1024px) 100vw, 100vw" className="hero-plate" /></div>
            <div className="hero-copy">
              <p className="eyebrow">{t.c1.eyebrow}</p>
              <h1 id="ch1-h" className="hero-h">{t.c1.title}</h1>
              <p className="hero-sub">{t.c1.sub}</p>
              <div className="hero-ctas">
                <Link className="btn btn-primary btn-lg" href="/demo/start">{d.nav.openDemo}</Link>
                <Link className="btn btn-secondary btn-lg" href="/preview/story"><Sparkles aria-hidden width={16} height={16} /> 4K Monsoon Cinema</Link>
                <Link className="btn btn-secondary btn-lg" href="/features">{t.c1.explore}</Link>
              </div>
              <a className="skip-story" href="#ch9">{t.c1.skip}</a>
              <p className="hero-note">{t.c1.note}</p>
              <label className="jump"><span className="sr-only">{t.jump}</span>
                <select defaultValue="" onChange={(e) => { if (e.target.value) location.hash = e.target.value; }}>
                  <option value="" disabled>{t.jump}</option>
                  {CH.map((id, i) => <option key={id} value={id}>{String(i + 1).padStart(2, "0")} · {t.chapters[i]}</option>)}
                </select>
              </label>
            </div>
            <p className="hero-caption" aria-hidden><ArrowDown width={16} /> {t.c1.scroll}</p>
          </div>
        </section>

        {/* 02 — The decision gap */}
        <section id="ch2" className="ch ch-ed ch-ivory" aria-labelledby="ch2-h">
          <div className="ch-in">
            <Contour />
            <ChapterHead n={2} title={t.c2.title} id="ch2-h" />
            <ol className="gap-list">{t.c2.items.map(([k, v], i) => <li key={k} className="reveal"><span className="gap-n">{i + 1}</span><h3>{k}</h3><p>{v}</p></li>)}</ol>
            <a className="link" href="#ch3">{t.c2.link} ↓</a>
          </div>
        </section>

        {/* 03 — See the living farm (canopy → aerial → map layers) */}
        <section id="ch3" className="ch ch-window ch-tall" data-window aria-labelledby="ch3-h">
          <div className="win-stick">
            <div className="win-plates" aria-hidden>
              <Plate plate="aerial" sizes="100vw" />
              <Plate plate="canopy" sizes="100vw" className="ch3-canopy" />
              <FieldTrace layer={layer} t={t} />
            </div>
            <div className="win-card ch3-card">
              <ChapterHead n={3} eyebrow={t.c3.eyebrow} title={t.c3.title} id="ch3-h" />
              <p>{t.c3.body} <b>{t.c3.caveat}</b></p>
              <div role="radiogroup" aria-label={t.c3.layerLabel} className="layer-chips">
                {t.c3.layers.map((l, i) => <label key={l} className="chip" aria-checked={layer === i}><input className="sr-only" type="radio" name="ch3l" checked={layer === i} onChange={() => setLayer(i)} />{l}</label>)}
              </div>
              <p className="meta">{t.c3.caption}</p>
              <div className="card-ctas"><Link className="btn btn-primary" href="/app/maps">{t.c3.openMaps}</Link><Link className="btn btn-secondary" href="/app/farm">{t.c3.openFarm}</Link></div>
            </div>
          </div>
        </section>

        {/* 04 — Decide before acting */}
        <section id="ch4" className="ch ch-ed ch-white" aria-labelledby="ch4-h">
          <div className="ch-in ch-split">
            <div><ChapterHead n={4} eyebrow={t.c4.eyebrow} title={t.c4.title} id="ch4-h" /><p className="ch-body reveal">{t.c4.body}</p>
              <div className="card-ctas reveal"><Link className="btn btn-primary" href="/app/farm/scenarios">{t.c4.compare}</Link><Link className="btn btn-secondary" href="/app/markets">{t.c4.markets}</Link></div></div>
            <div className="reveal"><DecidePreview t={t} /></div>
          </div>
          <Contour flip />
        </section>

        {/* 05 — Spend wisely, together */}
        <section id="ch5" className="ch ch-ed ch-ivory" aria-labelledby="ch5-h">
          <div className="ch-in ch-split ch-split-rev">
            <div><ChapterHead n={5} eyebrow={t.c5.eyebrow} title={t.c5.title} id="ch5-h" /><p className="ch-body reveal">{t.c5.body}</p>
              <div className="card-ctas reveal"><Link className="btn btn-primary" href="/app/inputs/documents">{t.c5.inspect}</Link><Link className="btn btn-secondary" href="/app/inputs/groups">{t.c5.groups}</Link></div></div>
            <SpendPreview t={t} />
          </div>
        </section>

        {/* 06 — Knowledge within reach */}
        <section id="ch6" className="ch ch-ed ch-white" aria-labelledby="ch6-h">
          <div className="ch-in ch-split">
            <div><ChapterHead n={6} eyebrow={t.c6.eyebrow} title={t.c6.title} id="ch6-h" /><p className="ch-body reveal">{t.c6.body}</p>
              <div className="card-ctas reveal"><Link className="btn btn-primary" href="/app/ask">{t.c6.ask}</Link><Link className="btn btn-secondary" href="/app/schemes">{t.c6.schemes}</Link><Link className="btn btn-quiet" href="/app/knowledge">{t.c6.knowledge}</Link></div></div>
            <KnowPreview t={t} />
          </div>
        </section>

        {/* 07 — Insights into actions */}
        <section id="ch7" className="ch ch-ed ch-ivory" aria-labelledby="ch7-h">
          <div className="ch-in">
            <ChapterHead n={7} eyebrow={t.c7.eyebrow} title={t.c7.title} id="ch7-h" />
            <p className="ch-body reveal">{t.c7.body}</p>
            <ActionsPreview t={t} />
            <Link className="btn btn-primary" href="/app/actions">{t.c7.cta}</Link>
          </div>
        </section>

        {/* 08 — Make every rupee visible */}
        <section id="ch8" className="ch ch-window" data-window aria-labelledby="ch8-h">
          <div className="win-stick">
            <div className="win-plates" aria-hidden><Plate plate="water" sizes="100vw" /></div>
            <div className="win-card win-card-wide ch8-card">
              <ChapterHead n={8} eyebrow={t.c8.eyebrow} title={t.c8.title} id="ch8-h" />
              <p>{t.c8.body}</p>
              <MoneyPreview t={t} />
              <Link className="btn btn-primary" href="/app/money">{t.c8.cta}</Link>
            </div>
          </div>
        </section>

        {/* 09 — The next season */}
        <section id="ch9" className="ch ch-window ch-finale" data-window aria-labelledby="ch9-h">
          <div className="win-plates" aria-hidden><Plate plate="harvest" portrait="harvestPortrait" sizes="100vw" /></div>
          <div className="finale-card">
            <ChapterHead n={9} title={t.c9.title} id="ch9-h" />
            <Link className="btn btn-primary btn-lg" href="/demo/start">{d.nav.openDemo}</Link>
          </div>
        </section>
        <section className="ch-index" aria-labelledby="index-h">
          <div className="ch-in">
            <h2 id="index-h" className="ch-title" style={{ fontSize: "clamp(30px,3.4vw,48px)" }}>{t.c9.index}</h2>
            <FeatureIndex t={t} />
            <div className="scope">
              <div><h3>{t.c9.scopeTitle}</h3><p>{t.c9.scope}</p><p className="meta">{t.c9.privacy}</p></div>
              <div className="scope-links"><Link className="btn btn-primary" href="/demo/start">{d.nav.openDemo}</Link><Link className="link" href="/about">{d.nav.about}</Link><Link className="link" href="/app/more/help">{d.more.help.title}</Link><a className="link" href="#main">{t.c9.top} ↑</a></div>
            </div>
          </div>
        </section>
      </main>
      <StoryFooter />
    </div>
  );
}
