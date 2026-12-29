"use client";
/**
 * Public-page motion kit (GSAP 3.15 SplitText + ScrollTrigger, no-charge standard licence).
 * Rules: text is in the DOM and readable before any script runs; every effect is skipped unless the
 * effective motion preference is "full"; scroll direction is never changed (no horizontal hijack).
 */
import { useEffect, useLayoutEffect, useRef, useState, type ElementType, type MutableRefObject, type ReactNode } from "react";
import { gsap } from "gsap";
import { ScrollTrigger } from "gsap/ScrollTrigger";
import { SplitText } from "gsap/SplitText";
import { useMotion } from "@/components/layout/Prefs";

gsap.registerPlugin(ScrollTrigger, SplitText);
const useIso = typeof window === "undefined" ? useEffect : useLayoutEffect;

/** Headline lines rise out of a mask, once, when they enter (or on load for the hero). */
export function SplitReveal({ as: Tag = "h2", children, className = "", delay = 0, onLoad = false, id }: {
  as?: ElementType; children: ReactNode; className?: string; delay?: number; onLoad?: boolean; id?: string;
}) {
  const ref = useRef<HTMLElement>(null);
  const pref = useMotion();
  useIso(() => {
    const el = ref.current;
    if (!el || pref !== "full") return;
    let split: SplitText | null = null;
    const ctx = gsap.context(() => {
      split = SplitText.create(el, {
        type: "lines", mask: "lines", linesClass: "sr-line", autoSplit: true,
        onSplit: (self) => gsap.from(self.lines, {
          yPercent: 110, duration: 1.15, ease: "expo.out", stagger: 0.085, delay,
          scrollTrigger: onLoad ? undefined : { trigger: el, start: "top 86%", once: true },
        }),
      });
    }, el);
    return () => { ctx.revert(); split?.revert(); };
  }, [pref, delay, onLoad]);
  return <Tag ref={ref} id={id} className={className}>{children}</Tag>;
}

/** A statement whose words fill in from faint to full ink as it scrolls through the viewport. */
export function ScrubWords({ children, className = "" }: { children: string; className?: string }) {
  const ref = useRef<HTMLParagraphElement>(null);
  const pref = useMotion();
  useIso(() => {
    const el = ref.current;
    if (!el || pref !== "full") return;
    const split = SplitText.create(el, { type: "words", wordsClass: "sw-word", aria: "none" });
    const css = getComputedStyle(el);
    const soft = css.getPropertyValue("--ink-soft").trim() || "#7a7f71";
    const ink = css.color;
    const tw = gsap.fromTo(split.words, { color: soft }, {
      color: ink, ease: "none", stagger: 0.08,
      scrollTrigger: { trigger: el, start: "top 80%", end: "bottom 42%", scrub: 0.6 },
    });
    return () => { tw.scrollTrigger?.kill(); tw.kill(); split.revert(); };
  }, [pref]);
  return <p ref={ref} className={className}>{children}</p>;
}

/** 0..1 progress of an element through the viewport, written into a ref (no re-render per frame). */
export function useScrollProgress(target: MutableRefObject<HTMLElement | null>, start = "top top", end = "bottom top") {
  const progress = useRef(0);
  useEffect(() => {
    const el = target.current;
    if (!el) return;
    const st = ScrollTrigger.create({ trigger: el, start, end, onUpdate: (s) => { progress.current = s.progress; } });
    return () => st.kill();
  }, [target, start, end]);
  return progress;
}

/** Image that unmasks from the bottom and drifts slower than the page (parallax) while in view. */
export function RevealImage({ src, srcSet, alt, className = "", sizes = "100vw", priority = false }: {
  src: string; srcSet?: string; alt: string; className?: string; sizes?: string; priority?: boolean;
}) {
  const wrap = useRef<HTMLDivElement>(null);
  const pref = useMotion();
  useIso(() => {
    const el = wrap.current;
    if (!el || pref !== "full") return;
    const img = el.querySelector("img");
    const ctx = gsap.context(() => {
      gsap.fromTo(el, { clipPath: "inset(18% 0% 0% 0%)" }, { clipPath: "inset(0% 0% 0% 0%)", ease: "expo.out", duration: 1.4, scrollTrigger: { trigger: el, start: "top 88%", once: true } });
      if (img) gsap.fromTo(img, { yPercent: -7, scale: 1.14 }, { yPercent: 7, scale: 1.14, ease: "none", scrollTrigger: { trigger: el, start: "top bottom", end: "bottom top", scrub: true } });
    }, el);
    return () => ctx.revert();
  }, [pref]);
  return (
    <div ref={wrap} className={`ri ${className}`}>
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src={src} srcSet={srcSet} sizes={sizes} alt={alt} loading={priority ? "eager" : "lazy"} decoding="async" />
    </div>
  );
}

/** The app itself, rising from the foot of the closing section as the page ends. */
export function ProductPlate() {
  return (
    <div className="v2-plate" aria-hidden="true">
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src="/grain/board/today.webp" width={1400} height={1050} alt="" loading="lazy" decoding="async" />
    </div>
  );
}

/** A floating specimen in 3D: idle float everywhere; tilt follows the pointer, or the scroll on touch. Full motion only. */
export function Tilt({ children, className = "" }: { children: ReactNode; className?: string }) {
  const ref = useRef<HTMLDivElement>(null);
  const pref = useMotion();
  useEffect(() => {
    const el = ref.current;
    if (!el || pref !== "full") return;
    const inner = el.firstElementChild as HTMLElement | null;
    if (!inner) return;
    const float = gsap.to(inner, { y: -14, duration: 3.2, ease: "sine.inOut", yoyo: true, repeat: -1, paused: true });
    const seen = new IntersectionObserver(([e]) => { if (e?.isIntersecting) float.play(); else float.pause(); }); seen.observe(el); // it floats only while somebody can see it
    if (!window.matchMedia("(pointer: fine)").matches) {
      const turn = gsap.fromTo(inner, { rotationY: -14, rotationX: 8 }, { rotationY: 14, rotationX: -8, ease: "none", scrollTrigger: { trigger: el, start: "top bottom", end: "bottom top", scrub: 0.5 } });
      return () => { seen.disconnect(); turn.scrollTrigger?.kill(); turn.kill(); float.kill(); gsap.set(inner, { clearProps: "transform" }); };
    }
    const rx = gsap.quickTo(inner, "rotationX", { duration: 0.9, ease: "power3.out" });
    const ry = gsap.quickTo(inner, "rotationY", { duration: 0.9, ease: "power3.out" });
    const move = (e: PointerEvent) => {
      const r = el.getBoundingClientRect();
      ry(((e.clientX - r.left) / r.width - 0.5) * 22);
      rx(-((e.clientY - r.top) / r.height - 0.5) * 16);
    };
    const leave = () => { rx(0); ry(0); };
    el.addEventListener("pointermove", move);
    el.addEventListener("pointerleave", leave);
    return () => { seen.disconnect(); el.removeEventListener("pointermove", move); el.removeEventListener("pointerleave", leave); float.kill(); gsap.set(inner, { clearProps: "transform" }); };
  }, [pref]);
  return <div ref={ref} className={`tilt ${className}`}><div className="tilt-in">{children}</div></div>;
}

/** Floating image preview that follows the cursor over an index list (desktop, full motion). */
export function useCursorPreview() {
  const box = useRef<HTMLDivElement>(null);
  const [img, setImg] = useState<string | null>(null);
  const pref = useMotion();
  const enabled = pref === "full";
  useEffect(() => {
    const el = box.current;
    if (!el || !enabled || !window.matchMedia("(pointer: fine)").matches) return;
    const x = gsap.quickTo(el, "x", { duration: 0.55, ease: "power3.out" });
    const y = gsap.quickTo(el, "y", { duration: 0.55, ease: "power3.out" });
    const r = gsap.quickTo(el, "rotation", { duration: 0.8, ease: "power3.out" });
    let lx = 0, on = false;
    // it follows the hand only while it shows, and appears where the hand is
    const move = (e: PointerEvent) => { const now = el.dataset.on !== undefined, px = e.clientX + 28, py = e.clientY - 120; if (now) { if (on) { x(px); y(py); r(Math.max(-4, Math.min(4, (e.clientX - lx) * 0.25))); } else { x(px, px); y(py, py); } } on = now; lx = e.clientX; };
    window.addEventListener("pointermove", move, { passive: true });
    return () => window.removeEventListener("pointermove", move);
  }, [enabled]);
  return { box, img, show: enabled ? setImg : () => {} };
}

/** Ensures ScrollTrigger measures after fonts and images settle (Bodoni swaps in after first paint). */
export function useRefreshOnFonts() {
  useEffect(() => {
    // `true`: never in the middle of a scroll, it waits for the end of it
    document.fonts?.ready.then(() => ScrollTrigger.refresh(true));
    const t = window.setTimeout(() => ScrollTrigger.refresh(true), 1200);
    return () => clearTimeout(t);
  }, []);
}

const RISE = ".v2-ix > li, .ov-season-list > li, .ov-tri-col, .ab-steps > li, .ab-card, .v2-rules > li, .v2-facts > div";

/**
 * Narrow screens, full motion: what a wide screen gives through hover and columns comes from scrolling.
 * Ruled rows and cards rise in as they arrive; a stacked panel sinks back as the next one covers it.
 */
export function useTouchMotion() {
  const pref = useMotion();
  useEffect(() => {
    if (pref !== "full" || !window.matchMedia("(max-width: 899px)").matches) return;
    const ctx = gsap.context(() => {
      const rows = gsap.utils.toArray<HTMLElement>(RISE);
      if (rows.length) {
        gsap.set(rows, { opacity: 0, y: 36 });
        ScrollTrigger.batch(rows, {
          start: "top 92%", once: true,
          onEnter: (batch) => gsap.to(batch, { opacity: 1, y: 0, duration: 0.9, ease: "expo.out", stagger: 0.08, overwrite: true, clearProps: "opacity,transform" }),
        });
      }
      const stack = document.querySelector<HTMLElement>(".v2-stack");
      if (!stack) return;
      const panels = Array.from(stack.children) as HTMLElement[];
      // measured live: a sticky panel's position cannot be cached
      const inners = panels.map((p) => p.firstElementChild as HTMLElement | null); let stuck: boolean[] = [], heights: number[] = [];
      // first every place is read, then every panel is set: turn and turn about, the browser lays the page out again for each
      const sink = () => { const tops = panels.map((p, i) => (stuck[i] || stuck[i - 1] ? p.getBoundingClientRect().top : 0)); inners.forEach((inner, i) => { const h = heights[i]!; if (inner && panels[i + 1] && stuck[i]) gsap.set(inner, { scale: 1 - gsap.utils.clamp(0, 1, (h - (tops[i + 1]! - tops[i]!)) / h) * 0.08 }); }); };
      const size = () => { stuck = panels.map((p) => getComputedStyle(p).position === "sticky"); heights = inners.map((n) => n?.offsetHeight || 1); sink(); };
      ScrollTrigger.create({ trigger: stack, start: "top bottom", end: "bottom top", onUpdate: sink, onRefresh: size });
    });
    return () => ctx.revert();
  }, [pref]);
}
