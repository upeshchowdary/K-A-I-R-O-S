"use client";
import { useEffect, useLayoutEffect, useRef, type RefObject } from "react";
import gsap from "gsap";
import { ScrollTrigger } from "gsap/ScrollTrigger";
import Lenis from "lenis";
import { still, touch } from "./media";

if (typeof window !== "undefined") gsap.registerPlugin(ScrollTrigger);
export { gsap, ScrollTrigger };
export { UPRIGHT, settled, touch, usePhone, useStill, useUpright } from "./media";
export const useIso = typeof window === "undefined" ? useEffect : useLayoutEffect;

export const clamp01 = (x: number) => (x < 0 ? 0 : x > 1 ? 1 : x);
/** 0→1 as p crosses [a, b], eased at both ends. */
export const ramp = (p: number, a: number, b: number) => { const t = clamp01((p - a) / (b - a)); return t * t * (3 - 2 * t); };
/** 1 inside [a, b], easing in and out over `f` on each side. For text that appears and leaves. */
export const windowed = (p: number, a: number, b: number, f = 0.03) => Math.min(ramp(p, a - f, a + f), 1 - ramp(p, b - f, b + f));
export const mix = (a: number, b: number, t: number) => a + (b - a) * t;
/** The part of what is left to go that is gone after `ms`, for a movement that settles in about four times `slow`: the same on a screen of 60 pictures a second and one of 240. */
export const settle = (ms: number, slow: number) => 1 - Math.exp(-Math.min(ms, 100) / slow);

/** The height of the screen as a scene sees it: its pin. A phone has three others, which change or not as the address bar comes and goes, and with those a scene is not where its stops are. */
export const pinOf = (el: HTMLElement) => el.querySelector<HTMLElement>(":scope > .g-pin")?.offsetHeight || innerHeight;
/** The height of a section in screens. */
export const screens = (el: HTMLElement) => el.offsetHeight / pinOf(el);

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
    const st = ScrollTrigger.create({ trigger: el, start: "top top", end: () => `+=${Math.max(1, el.offsetHeight - pinOf(el))}`, onUpdate: (s) => { p = s.progress; cb.current(p, on); }, onRefresh: (s) => { p = s.progress; cb.current(p, on); } });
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

/** The moment this frame is shown, in milliseconds. A clock read while the frame is being made runs a little early or late each time, and even movement would tremble with it. */
export const frameTime = () => Number(document.timeline.currentTime ?? performance.now());

/** Holds the page still behind an open menu, with a wheel or a finger. */
export const holdPage = (on: boolean) => { if (lenis) { if (on) lenis.stop(); else lenis.start(); } else document.documentElement.toggleAttribute("data-held", on); };
/** An eased way to a place on the page that is near. */
export const scrollNear = (y: number) => { if (lenis) lenis.scrollTo(y); else window.scrollTo({ top: y, behavior: still.get() ? "instant" : "smooth" }); };

let lenis: Lenis | null = null;
export const getLenis = () => lenis;
/** For a page that makes its own smooth scrolling: the header and the clear stops use the same one. */
export const holdLenis = (l: Lenis | null) => { lenis = l; };
/** Eased wheel scrolling, native on touch. One per page. Links to a place on the page belong to `useRest`. */
export function useSmoothScroll() {
  useEffect(() => {
    if (still.get()) return; if (touch()) { gsap.ticker.lagSmoothing(0); return; } // a finger scrolls the page itself; ScrollTrigger listens to that
    const l = new Lenis({ lerp: 0.14 }); lenis = l;
    const tick = () => l.raf(frameTime());
    l.on("scroll", ScrollTrigger.update); gsap.ticker.add(tick); gsap.ticker.lagSmoothing(0);
    return () => { gsap.ticker.remove(tick); l.destroy(); lenis = null; };
  }, []);
}
