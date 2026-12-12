"use client";
/**
 * /preview/story — ch01–ch03 assembled as the final page will be: the site's public header, one tall
 * scroll track driving one persistent canvas (Lenis → GSAP ScrollTrigger → transient store), chapter copy
 * in the DOM (fades with its chapter; ch01's headline also stands in the 3D scene) and the site footer as
 * a quiet end. Not linked from any navigation.
 */
/* eslint-disable react-hooks/immutability -- the engine store is a transient mutable object by design (no React
   state per frame); GSAP and pointer handlers write into it, the render loop reads it. */
import dynamic from "next/dynamic";
import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { gsap } from "gsap";
import { ScrollTrigger } from "gsap/ScrollTrigger";
import Lenis from "lenis";
import { useI18n } from "@/lib/i18n";
import { useDemo } from "@/lib/store";
import { useMotion } from "@/components/layout/Prefs";
import { PublicHeader } from "@/components/layout/PublicHeader";
import { StoryFooter } from "@/components/story/StoryFooter";
import { createEngineStore, type EngineState } from "./store";
import { STORY_CHAPTERS, storyAt, storyLayout } from "./story";
import { resolveTier, tierSettings, clampTier, type Tier } from "./tiers";
import { detectTier } from "./detectTier";
import type { StoryChapter } from "./StoryStage";
import styles from "./story-preview.module.css";
import "@/styles/story.css";

const StoryStage = dynamic(() => import("./StoryStage"), { ssr: false });
gsap.registerPlugin(ScrollTrigger);

export interface ChapterCopy { id: string; kicker: string; headline: string; support?: string; fNumber?: number; cropX?: number; poster: string | null }

declare global {
  interface Window { __depthStory?: { state: EngineState; seek: (p: number) => void; tier: number } }
}

const noop = () => () => {};
function webgl2(): boolean {
  if (new URLSearchParams(location.search).get("nowebgl") === "1") return false;
  try { return !!document.createElement("canvas").getContext("webgl2"); } catch { return false; }
}

export default function StoryPreview({ copy, after, footer }: { copy: ChapterCopy[]; after?: React.ReactNode; footer?: React.ReactNode }) {
  const { d } = useI18n();
  const motion = useMotion();
  const setPref = useDemo((s) => s.set);
  const quality = useDemo((s) => s.quality);
  const store = useMemo(() => createEngineStore(), []);
  const track = useRef<HTMLDivElement>(null);
  const copyRefs = useRef<Array<HTMLDivElement | null>>([]);
  const lenisRef = useRef<Lenis | null>(null);
  const hasGL = useSyncExternalStore(noop, webgl2, () => false);
  const [detected, setDetected] = useState<{ tier: Tier; mobile: boolean } | null>(null);
  const forcedTier = useSyncExternalStore(noop, () => new URLSearchParams(location.search).get("tier"), () => null);
  const [playing, setPlaying] = useState(true);
  const [activePoster, setActivePoster] = useState(() => copy[0]?.poster ?? null);
  const [activeChapterId, setActiveChapterId] = useState(() => STORY_CHAPTERS[0]?.id ?? "ch01");
  const ready = useSyncExternalStore(store.subscribe, () => store.state.ready, () => false);

  const chapters: StoryChapter[] = useMemo(() => STORY_CHAPTERS.map((c) => {
    const k = copy.find((x) => x.id === c.id);
    return { ...c, title: k?.headline, fNumber: k?.fNumber, cropX: k?.cropX };
  }), [copy]);
  const lay = useMemo(() => storyLayout(chapters), [chapters]);
  const activeReady = useSyncExternalStore(
    store.subscribe,
    () => Boolean(store.state.debug[`loaded_${activeChapterId}`]),
    () => false,
  );

  useEffect(() => {
    let dead = false;
    detectTier().then((r) => { if (!dead) setDetected({ tier: r.tier, mobile: r.mobile }); });
    return () => { dead = true; };
  }, []);
  const gpu = forcedTier !== null ? { tier: clampTier(Number(forcedTier)), mobile: false } : detected;
  const gpuTier = gpu?.tier ?? null, gpuMobile = gpu?.mobile ?? false;
  const settings = useMemo(() => (gpuTier !== null ? tierSettings(resolveTier(gpuTier, quality), { mobile: gpuMobile, devicePixelRatio: window.devicePixelRatio }) : null), [gpuTier, gpuMobile, quality]);

  useEffect(() => { store.state.motion = motion; store.state.snap = true; store.emit(); }, [motion, store]);
  useEffect(() => { store.state.playing = playing; store.emit(); }, [playing, store]);

  // ---- Lenis: one smooth-scroll owner (full motion, fine pointer)
  useEffect(() => {
    if (motion !== "full" || !matchMedia("(pointer: fine)").matches) return;
    const lenis = new Lenis({ autoRaf: false });
    lenisRef.current = lenis;
    lenis.on("scroll", ScrollTrigger.update);
    const tick = (time: number) => lenis.raf(time * 1000);
    gsap.ticker.add(tick);
    gsap.ticker.lagSmoothing(0);
    return () => { gsap.ticker.remove(tick); gsap.ticker.lagSmoothing(500, 33); lenis.destroy(); lenisRef.current = null; };
  }, [motion]);

  // ---- master timeline: scroll → story progress (channels are sampled from it per frame, so the whole
  //      story is a pure function of progress and exactly reversible)
  useEffect(() => {
    const el = track.current; if (!el) return;
    const proxy = { p: 0 };
    const paint = () => {
      const st = storyAt(proxy.p, chapters, lay);
      const curId = chapters[st.index]?.id ?? "ch01";
      setActiveChapterId((prev) => (prev === curId ? prev : curId));
      const curPoster = copy[st.index]?.poster ?? copy[0]?.poster ?? null;
      if (curPoster) setActivePoster((prev) => (prev === curPoster ? prev : curPoster));
      copyRefs.current.forEach((n, i) => {
        if (!n) return;
        const on = !st.end && st.index === i && !st.transition;
        const local = on ? st.local : 0;
        // Ch01 is legible from p=0; Ch02/03 rise in smoothly and stay visible cleanly across their scenes
        const fadeIn = i === 0 ? 1 : Math.min(1, local / 0.08);
        const fadeOutAt = i === 0 ? 0.34 : i === 1 ? 0.62 : 0.78;
        const o = on ? fadeIn * (1 - Math.max(0, (local - fadeOutAt) / 0.12)) : 0;
        n.style.opacity = String(Math.max(0, Math.min(1, o)));
      });
    };
    const headerPx = () => parseFloat(getComputedStyle(document.documentElement).getPropertyValue("--header-total")) || 0;
    const ctx = gsap.context(() => {
      gsap.to(proxy, {
        p: 1, ease: "none",
        scrollTrigger: {
          trigger: el,
          start: () => `top ${headerPx()}px`,
          end: "bottom bottom",
          scrub: motion === "full" ? true : false,
          onUpdate: (st) => { proxy.p = st.progress; store.state.progress = st.progress; paint(); store.emit(); },
        },
      });
    }, el);
    store.state.snap = true; paint();
    const raf = requestAnimationFrame(() => ScrollTrigger.refresh());
    const ro = new ResizeObserver(() => ScrollTrigger.refresh());
    ro.observe(el);
    return () => { cancelAnimationFrame(raf); ro.disconnect(); ctx.revert(); };
  }, [motion, store, chapters, lay, copy]);

  // ---- capture/test hook
  useEffect(() => {
    window.__depthStory = {
      state: store.state, tier: settings?.tier ?? -1,
      seek: (p: number) => {
        const el = track.current; if (!el) return;
        lenisRef.current?.resize(); ScrollTrigger.refresh();
        const hdr = parseFloat(getComputedStyle(document.documentElement).getPropertyValue("--header-total")) || 0;
        const top = Math.max(0, el.getBoundingClientRect().top + window.scrollY - hdr);
        const y = top + p * Math.max(1, el.offsetHeight - window.innerHeight + hdr);
        if (lenisRef.current) lenisRef.current.scrollTo(y, { immediate: true, force: true }); else window.scrollTo(0, y);
        ScrollTrigger.update();
        store.state.snap = true; store.emit();
      },
    };
    return () => { delete window.__depthStory; };
  }, [store, settings]);

  const showCanvas = hasGL && settings !== null && settings.tier > 0;
  const first = copy[0];
  const posterSrc = activePoster ?? first?.poster ?? null;
  return (
    <div className={styles.page}>
      <PublicHeader onDark />
      <main>
        <div ref={track} className={styles.track} style={{ height: `${lay.totalVh}vh` }}>
          <section className={styles.stage} aria-label={first?.kicker}>
            {/* eslint-disable-next-line @next/next/no-img-element -- poster paints before WebGL and on Motion: Off */}
            {posterSrc && <img className={styles.poster} src={posterSrc} alt="" fetchPriority="high" decoding="async" />}
            {showCanvas && (
              <div className={styles.canvas} data-ready={activeReady && motion !== "off"}>
                <StoryStage chapters={chapters} store={store} settings={settings} />
              </div>
            )}
            {copy.map((c, i) => (
              <div key={c.id} ref={(n) => { copyRefs.current[i] = n; }} className={styles.copy} lang="en" style={{ opacity: i === 0 ? 1 : 0 }}>
                <p className={styles.kicker}>{c.kicker}</p>
                {/* ch01's headline also stands in the scene in 3D; DOM copy stays visible in Motion: Off */}
                <h2 className={i === 0 && showCanvas && ready && motion !== "off" ? styles.srOnly : styles.headline}>{c.headline}</h2>
                {c.support && <p className={styles.support}>{c.support}</p>}
              </div>
            ))}
            <div className={styles.controls}>
              {motion === "full" && (
                <button type="button" className={styles.btn} onClick={() => setPlaying((p) => !p)} aria-pressed={!playing}>
                  {playing ? d.prefs.pause : d.prefs.play}
                </button>
              )}
              <button type="button" className={styles.btn} aria-pressed={motion === "off"} onClick={() => setPref("motion", motion === "off" ? null : "off")}>
                {d.prefs.motion}: {motion === "off" ? d.prefs.motionOff : motion === "reduced" ? d.prefs.motionReduced : d.prefs.motionFull}
              </button>
            </div>
          </section>
        </div>
        {after}
      </main>
      {footer ?? <StoryFooter />}
    </div>
  );
}
