"use client";
/**
 * The overview film (/ and /preview/story): the public header floating over a full-bleed stage, one scroll
 * track driving one persistent canvas (Lenis → GSAP ScrollTrigger → transient store), and the copy as
 * beats: two per chapter, each in its own scroll window clear of the cuts (BEAT_WINDOWS), placed on the
 * frame where the picture leaves room. A bar along the foot of the stage shows the chapters (and jumps to
 * them) and skips the film. The film is stopped with Motion: Off in the header's display settings.
 */
/* eslint-disable react-hooks/immutability -- the engine store is a transient mutable object by design (no React
   state per frame); GSAP and pointer handlers write into it, the render loop reads it. */
import dynamic from "next/dynamic";
import { useEffect, useMemo, useRef, useState, useSyncExternalStore, type MouseEvent, type ReactNode } from "react";
import { ArrowDown, ArrowUpRight } from "lucide-react";
import { gsap } from "gsap";
import { ScrollTrigger } from "gsap/ScrollTrigger";
import Lenis from "lenis";
import { useI18n, fmt } from "@/lib/i18n";
import { TactileButton } from "@/components/ui/MotionPrimitives";
import { useDemo } from "@/lib/store";
import { useMotion } from "@/components/layout/Prefs";
import { PublicHeader } from "@/components/layout/PublicHeader";
import { StoryFooter } from "@/components/story/StoryFooter";
import { createEngineStore, type EngineState } from "./store";
import { BEAT_WINDOWS, STORY_CHAPTERS, storyAt, storyLayout, type BeatWindow } from "./story";
import { resolveTier, tierSettings, clampTier, type Tier } from "./tiers";
import { detectTier } from "./detectTier";
import type { StoryChapter } from "./StoryStage";
import styles from "./story-preview.module.css";

const StoryStage = dynamic(() => import("./StoryStage"), { ssr: false });
gsap.registerPlugin(ScrollTrigger);

export interface BeatCopy { kicker: string; headline: string; support?: string; proof?: string }
export interface ChapterCopy extends BeatCopy { id: string; a11y?: string; more?: BeatCopy; fNumber?: number; cropX?: number; poster: string | null }
interface Beat extends BeatCopy { key: string; ci: number; lead: boolean; a11y?: string; win: BeatWindow }
const FALLBACK_WINDOW: BeatWindow = { from: 0, to: 0.8, place: "bottom" };
const clamp01 = (v: number) => (v < 0 ? 0 : v > 1 ? 1 : v);

declare global {
  interface Window { __depthStory?: { state: EngineState; seek: (p: number) => void; tier: number } }
}

const noop = () => () => {};
function webgl2(): boolean {
  if (new URLSearchParams(location.search).get("nowebgl") === "1") return false;
  try { return !!document.createElement("canvas").getContext("webgl2"); } catch { return false; }
}

export default function StoryPreview({ copy, intro, after, footer, extras, skipTo }: {
  copy: ChapterCopy[]; intro?: ReactNode; after?: ReactNode; footer?: ReactNode;
  /** extra content under a beat, keyed by beat key (`ch01b` = ch01's second beat) */
  extras?: Record<string, ReactNode>;
  /** id of the section after the film, for "Skip the film" */
  skipTo?: string;
}) {
  const { d } = useI18n();
  const motion = useMotion();
  const quality = useDemo((s) => s.quality);
  const framed = Boolean(intro);
  const store = useMemo(() => createEngineStore(), []);
  const track = useRef<HTMLDivElement>(null);
  const copyRefs = useRef<Array<HTMLDivElement | null>>([]);
  const railRefs = useRef<Array<HTMLSpanElement | null>>([]);
  const lenisRef = useRef<Lenis | null>(null);
  const hasGL = useSyncExternalStore(noop, webgl2, () => false);
  const [detected, setDetected] = useState<{ tier: Tier; mobile: boolean } | null>(null);
  const forcedTier = useSyncExternalStore(noop, () => new URLSearchParams(location.search).get("tier"), () => null);
  const [activePoster, setActivePoster] = useState(() => copy[0]?.poster ?? null);
  const [activeChapterId, setActiveChapterId] = useState(() => STORY_CHAPTERS[0]?.id ?? "ch01");

  const chapters: StoryChapter[] = useMemo(() => STORY_CHAPTERS.map((c) => {
    const k = copy.find((x) => x.id === c.id);
    return { ...c, title: k?.headline, fNumber: k?.fNumber, cropX: k?.cropX };
  }), [copy]);
  const lay = useMemo(() => storyLayout(chapters), [chapters]);
  const beats: Beat[] = useMemo(() => copy.flatMap((c, ci) => {
    const w = BEAT_WINDOWS[c.id] ?? [FALLBACK_WINDOW];
    const list: Beat[] = [{ key: `${c.id}a`, ci, lead: true, kicker: c.kicker, headline: c.headline, support: c.support, proof: c.proof, a11y: c.a11y, win: w[0]! }];
    if (c.more && w[1]) list.push({ key: `${c.id}b`, ci, lead: false, ...c.more, win: w[1] });
    return list;
  }), [copy]);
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

  // ---- phones: tilting the device looks around. Only where no permission prompt is needed (not iOS), and
  //      browsers deliver these events on https only; the swipe look in StoryStage works everywhere
  useEffect(() => {
    if (motion !== "full" || !matchMedia("(pointer: coarse)").matches || typeof DeviceOrientationEvent === "undefined") return;
    if ((DeviceOrientationEvent as unknown as { requestPermission?: unknown }).requestPermission) return;
    let base: { b: number; g: number } | null = null;
    const unit = (v: number) => Math.max(-1, Math.min(1, v));
    const onTilt = (e: DeviceOrientationEvent) => {
      if (e.beta === null || e.gamma === null) return;
      base ??= { b: e.beta, g: e.gamma };
      store.state.gyro = { x: unit((e.gamma - base.g) / 15), y: unit((base.b - e.beta) / 15) };
      store.emit();
    };
    window.addEventListener("deviceorientation", onTilt);
    return () => { window.removeEventListener("deviceorientation", onTilt); store.state.gyro = null; };
  }, [motion, store]);

  // ---- Lenis: one smooth-scroll owner (full motion, fine pointer)
  useEffect(() => {
    if (motion !== "full" || !matchMedia("(pointer: fine)").matches) return;
    // each wheel notch travels ~30 % further than native and is eased in over ~half a second (lerp 0.075 at
    // 60 fps): the film reads as one long glide, never a step, and still settles where the hand stops
    // (2026-12-18: lerp 0.075 → 0.1 — the owner found the glide "sticky"; this answers the hand sooner and still glides)
    const lenis = new Lenis({ autoRaf: false, lerp: 0.1, wheelMultiplier: 1.2 });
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
      // each beat rises in over 5 % of its chapter and fades out over the last 6 % of its window
      copyRefs.current.forEach((n, bi) => {
        const b = beats[bi];
        if (!n || !b) return;
        const on = !st.end && !st.transition && st.index === b.ci;
        const fin = b.win.from <= 0 ? 1 : clamp01((st.local - b.win.from) / 0.05);
        const o = on ? fin * clamp01((b.win.to - st.local) / 0.06) : 0;
        n.style.opacity = o.toFixed(3);
        // faded beats stay in the accessibility tree (headings, descriptions); only a faded call to action
        // is taken out of reach, so an invisible link can never be tabbed to or clicked
        n.querySelector("[data-actions]")?.toggleAttribute("inert", o < 0.5);
        n.style.setProperty("--rise", `${((1 - fin) * 18).toFixed(1)}px`);
      });
      const cur = st.transition ? st.transition.from : st.index;
      railRefs.current.forEach((n, i) => {
        if (!n) return;
        n.style.transform = `scaleX(${(st.end || i < cur ? 1 : i === cur ? st.local : 0).toFixed(4)})`;
        const btn = n.closest("button");
        if (btn) btn.toggleAttribute("data-active", i === cur && !st.end);
      });
    };
    const ctx = gsap.context(() => {
      gsap.to(proxy, {
        p: 1, ease: "none",
        scrollTrigger: {
          trigger: el,
          start: "top top",
          end: "bottom bottom",
          scrub: motion === "full" ? true : false,
          onUpdate: (st) => { proxy.p = st.progress; store.state.progress = st.progress; paint(); store.emit(); },
        },
      });
    }, el);
    // the film waits as a framed window under the white intro and opens to full bleed as it reaches the top
    const stageEl = el.querySelector<HTMLElement>("section");
    const opener = framed && stageEl && motion === "full" ? ScrollTrigger.create({
      trigger: el, start: "top bottom", end: "top top",
      onUpdate: (st) => stageEl.style.setProperty("--open", (1 - (1 - st.progress) ** 2.2).toFixed(4)),
    }) : null;
    if (stageEl && !opener) stageEl.style.setProperty("--open", "1");
    store.state.snap = true; paint();
    const raf = requestAnimationFrame(() => ScrollTrigger.refresh());
    const ro = new ResizeObserver(() => ScrollTrigger.refresh());
    ro.observe(el);
    return () => { cancelAnimationFrame(raf); ro.disconnect(); opener?.kill(); ctx.revert(); };
  }, [motion, store, chapters, lay, copy, beats, framed]);

  // ---- capture/test hook
  useEffect(() => {
    window.__depthStory = {
      state: store.state, tier: settings?.tier ?? -1,
      seek: (p: number) => {
        const el = track.current; if (!el) return;
        lenisRef.current?.resize(); ScrollTrigger.refresh();
        const top = Math.max(0, el.getBoundingClientRect().top + window.scrollY);
        const y = top + p * Math.max(1, el.offsetHeight - window.innerHeight);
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
  const o = d.ov2;

  /** smooth-scroll to a story position (0..1) or an element; native scroll when Lenis is off */
  const glide = (to: number | HTMLElement) => {
    const el = track.current; if (!el) return;
    const y = typeof to === "number"
      ? el.getBoundingClientRect().top + window.scrollY + to * Math.max(1, el.offsetHeight - window.innerHeight)
      : to.getBoundingClientRect().top + window.scrollY;
    if (lenisRef.current) lenisRef.current.scrollTo(y, { duration: 1.4 });
    else window.scrollTo({ top: y, behavior: motion === "full" ? "smooth" : "auto" });
  };
  const chapterStart = (i: number) => {
    const c = chapters[i]; const w = BEAT_WINDOWS[c?.id ?? ""]?.[0];
    if (!c || i === 0) return 0;
    return (lay.starts[i]! + ((w?.from ?? 0) + 0.06) * c.spanVh) / lay.totalVh;
  };
  const onSkip = (e: MouseEvent<HTMLAnchorElement>) => {
    const t = skipTo ? document.getElementById(skipTo) : null;
    if (!t) return;
    e.preventDefault();
    glide(t);
    t.focus({ preventScroll: true });
  };

  return (
    <div className={styles.page}>
      <PublicHeader overlay />
      <main id="main">
        {intro}
        <div ref={track} id="film" className={styles.track} data-framed={intro ? "" : undefined} style={{ height: `${lay.totalVh}vh` }}>
          <section className={styles.stage} aria-label={o.filmLabel}>
            {/* eslint-disable-next-line @next/next/no-img-element -- poster paints before WebGL and on Motion: Off */}
            {posterSrc && <img className={styles.poster} src={posterSrc} alt="" fetchPriority="high" decoding="async" />}
            {showCanvas && (
              <div className={styles.canvas} data-ready={activeReady && motion !== "off"}>
                <StoryStage chapters={chapters} store={store} settings={settings} />
              </div>
            )}
            <div className={styles.scrim} aria-hidden />
            {beats.map((b, bi) => {
              return (
                <div key={b.key} ref={(n) => { copyRefs.current[bi] = n; }} className={styles.copy} data-place={b.win.place} lang="en"
                  style={{ opacity: bi === 0 ? 1 : 0 }}>
                  <p className={styles.kicker}>{b.kicker}</p>
                  {/* one headline, always in the page: never swapped for an in-scene copy, so it cannot jump on load */}
                  {b.lead
                    ? <h2 className={styles.headline}>{b.headline}</h2>
                    : <h3 className={styles.headline}>{b.headline}</h3>}
                  {b.support && <p className={styles.support}>{b.support}</p>}
                  {b.proof && <p className={styles.proof}>{b.proof}</p>}
                  {extras?.[b.key]}
                  {bi === 0 && (
                    <div className={styles.actions} data-actions>
                      <TactileButton variant="light" size="lg" href="/app/today">{d.pub2.openDemo}<ArrowUpRight aria-hidden /></TactileButton>
                    </div>
                  )}
                  {b.a11y && <p className={styles.srOnly}>{b.a11y}</p>}
                </div>
              );
            })}
            <div className={styles.bar}>
              <nav className={styles.rail} aria-label={o.chapters}>
                <ol>
                  {chapters.map((c, i) => {
                    const name = o.chapterNames[i] ?? c.id;
                    return (
                      <li key={c.id}>
                        <button type="button" onClick={() => glide(chapterStart(i))} aria-label={fmt(o.goToChapter, { n: i + 1, name })} data-active={i === 0 || undefined}>
                          <span className={styles.railN}>{String(i + 1).padStart(2, "0")}</span>
                          <span className={styles.railName}>{name}</span>
                          <span className={styles.railTrack} aria-hidden><span ref={(n) => { railRefs.current[i] = n; }} className={styles.railFill} /></span>
                        </button>
                      </li>
                    );
                  })}
                </ol>
              </nav>
              <div className={styles.controls}>
                {skipTo && <a className={styles.btn} href={`#${skipTo}`} onClick={onSkip}>{o.skip}<ArrowDown aria-hidden /></a>}
              </div>
            </div>
          </section>
        </div>
        {after}
      </main>
      {footer ?? <StoryFooter />}
    </div>
  );
}
