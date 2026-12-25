"use client";
import { useEffect, useSyncExternalStore } from "react";
import { useDemo, type MotionPref } from "@/lib/store";

const mq = () => window.matchMedia("(prefers-reduced-motion: reduce)");
function subscribe(cb: () => void) { const m = mq(); m.addEventListener("change", cb); return () => m.removeEventListener("change", cb); }
export function useOsReducedMotion(): boolean {
  return useSyncExternalStore(subscribe, () => mq().matches, () => false);
}

/** Effective motion: explicit user choice wins; otherwise OS reduce-motion → "reduced". */
export function useMotion(): MotionPref {
  const pref = useDemo((s) => s.motion);
  const os = useOsReducedMotion();
  return pref ?? (os ? "reduced" : "full");
}

/** Applies preferences to <html> (data-motion / data-font) — CSS reacts globally. */
export function Prefs() {
  const motion = useMotion();
  const font = useDemo((s) => s.fontSize);
  useEffect(() => {
    const h = document.documentElement;
    h.dataset.motion = motion;
    h.dataset.font = font;
  }, [motion, font]);
  return null;
}
