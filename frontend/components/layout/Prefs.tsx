"use client";
/**
 * Movement and text size as chosen in Settings, for the public pages. They are read straight from where the farm pages keep them (lib/store.ts):
 * the store itself would bring the sample farm and the checks of every saved thing to a page that needs two words.
 */
import { useEffect, useSyncExternalStore } from "react";
import type { MotionPref } from "@/lib/store";

const mq = () => window.matchMedia("(prefers-reduced-motion: reduce)");
/** Sent by the small chat when somebody asks it for less movement (inside/help/Along.tsx). */
export const LOOK = "kairos-look";
function subscribe(cb: () => void) {
  const m = mq(); m.addEventListener("change", cb); addEventListener("storage", cb); addEventListener(LOOK, cb);
  return () => { m.removeEventListener("change", cb); removeEventListener("storage", cb); removeEventListener(LOOK, cb); };
}
function kept(k: "motion" | "fontSize"): string | null { try { const v: unknown = JSON.parse(localStorage.getItem("kairos-demo") ?? "{}")?.state?.[k]; return typeof v === "string" ? v : null; } catch { return null; } }
const motionNow = (): MotionPref => { const v = kept("motion"); return v === "full" || v === "reduced" || v === "off" ? v : mq().matches ? "reduced" : "full"; };

/** Effective motion: explicit user choice wins; otherwise OS reduce-motion → "reduced". */
export const useMotion = (): MotionPref => useSyncExternalStore(subscribe, motionNow, () => "full");

/** Applies preferences to <html> (data-motion / data-font) — CSS reacts globally. */
export function Prefs() {
  const motion = useMotion(), font = useSyncExternalStore(subscribe, () => (kept("fontSize") === "large" ? "large" : "normal"), () => "normal");
  useEffect(() => {
    const h = document.documentElement;
    h.dataset.motion = motion;
    h.dataset.font = font;
  }, [motion, font]);
  return null;
}
