"use client";
import { useEffect, useLayoutEffect, useRef, useSyncExternalStore, type RefObject } from "react";
import gsap from "gsap";
import { ScrollTrigger } from "gsap/ScrollTrigger";
import Lenis from "lenis";

if (typeof window !== "undefined") gsap.registerPlugin(ScrollTrigger);
export { gsap, ScrollTrigger };
export const useIso = typeof window === "undefined" ? useEffect : useLayoutEffect;

export const clamp01 = (x: number) => (x < 0 ? 0 : x > 1 ? 1 : x);
/** 0→1 as p crosses [a, b], eased at both ends. */
export const ramp = (p: number, a: number, b: number) => { const t = clamp01((p - a) / (b - a)); return t * t * (3 - 2 * t); };
/** 1 inside [a, b], easing in and out over `f` on each side. For text that appears and leaves. */
export const windowed = (p: number, a: number, b: number, f = 0.03) => Math.min(ramp(p, a - f, a + f), 1 - ramp(p, b - f, b + f));
export const mix = (a: number, b: number, t: number) => a + (b - a) * t;

const media = (q: string) => ({ sub: (cb: () => void) => { const m = matchMedia(q); m.addEventListener("change", cb); return () => m.removeEventListener("change", cb); }, get: () => matchMedia(q).matches });
const still = media("(prefers-reduced-motion: reduce)"); const phone = media("(max-width: 760px)");
/** Phones, and any screen held upright: these get the portrait films. Keep in step with the same query in the CSS and <source> tags. */
export const UPRIGHT = "(max-width: 760px), (max-aspect-ratio: 4/5)"; const upright = media(UPRIGHT);
/** True when the reader asked for less motion. False on the server, so markup must be complete without motion. */
export const useStill = () => useSyncExternalStore(still.sub, still.get, () => false);
export const usePhone = () => useSyncExternalStore(phone.sub, phone.get, () => false);
export const useUpright = () => useSyncExternalStore(upright.sub, upright.get, () => false);

/**
 * Progress of a tall section whose first child is a `.g-pin`. `onProgress(p, on)` runs on scroll: p is 0 when the section's top
 * meets the top of the screen and 1 when its bottom meets the bottom; `on` is false when the section is off screen (stop drawing).
 */
export function useStage(ref: RefObject<HTMLElement | null>, onProgress: (p: number, on: boolean) => void, enabled = true) {
  const cb = useRef(onProgress);
  useIso(() => { cb.current = onProgress; });
  useIso(() => {
    const el = ref.current; if (!el || !enabled) return;
    let on = false; let p = 0;
    const st = ScrollTrigger.create({ trigger: el, start: "top top", end: "bottom bottom", onUpdate: (s) => { p = s.progress; cb.current(p, on); }, onRefresh: (s) => { p = s.progress; cb.current(p, on); } });
    const io = new IntersectionObserver(([e]) => { on = !!e?.isIntersecting; cb.current(p, on); }, { rootMargin: "20% 0px" });
    io.observe(el);
    return () => { st.kill(); io.disconnect(); };
  }, [ref, enabled]);
}

/** Pixels a canvas should hold for a picture of `srcW` x `srcH` that covers a box: never more than the picture has. The screen stretches the rest at no cost, and a scroll stays smooth. */
export const filmRatio = (w: number, h: number, srcW: number, srcH: number) => Math.min(devicePixelRatio || 1, 1.5, 1 / Math.max(w / srcW, h / srcH, 0.01));

/** Marks a section with `data-near` once it is two screens away. Pictures named in CSS wait for it: unlike <img loading="lazy">, they have no patience of their own. */
export function useNear(ref: RefObject<HTMLElement | null>) {
  useEffect(() => {
    const el = ref.current; if (!el) return;
    const io = new IntersectionObserver(([e]) => { if (e?.isIntersecting) { io.disconnect(); el.dataset.near = ""; } }, { rootMargin: "200% 0px" }); io.observe(el); return () => io.disconnect();
  }, [ref]);
}

let lenis: Lenis | null = null;
export const getLenis = () => lenis;
/** For a page that makes its own smooth scrolling: the header and the clear stops use the same one. */
export const holdLenis = (l: Lenis | null) => { lenis = l; };
/** Eased wheel scrolling, native on touch. One per page. */
export function useSmoothScroll() {
  useEffect(() => {
    if (still.get()) return;
    const l = new Lenis({ lerp: 0.11, anchors: true }); lenis = l;
    const tick = (t: number) => l.raf(t * 1000);
    l.on("scroll", ScrollTrigger.update); gsap.ticker.add(tick); gsap.ticker.lagSmoothing(0);
    return () => { gsap.ticker.remove(tick); l.destroy(); lenis = null; };
  }, []);
}
