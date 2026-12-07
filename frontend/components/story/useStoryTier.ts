"use client";
import { useSyncExternalStore } from "react";
import { useDemo } from "@/lib/store";
import { useMotion } from "@/components/layout/Prefs";

export type StoryTier = "static" | "balanced" | "immersive";

const noop = () => () => {};
function capable(): boolean {
  if (typeof window === "undefined") return false;
  if (new URLSearchParams(location.search).get("nowebgl") === "1") return false;
  try {
    const c = document.createElement("canvas");
    if (!c.getContext("webgl2")) return false;
  } catch { return false; }
  const nav = navigator as Navigator & { deviceMemory?: number; connection?: { saveData?: boolean } };
  if (nav.connection?.saveData) return false;
  return true;
}
function autoHigh(): boolean {
  if (typeof window === "undefined") return false;
  const nav = navigator as Navigator & { deviceMemory?: number };
  return matchMedia("(pointer: fine)").matches && window.innerWidth >= 900 && (nav.deviceMemory ?? 8) >= 4;
}

/**
 * Static: no motion (Off). Balanced: DOM motion + still plates (default on phones / low memory / reduced
 * motion has its own path). Immersive: one bounded WebGL scene. OS reduce-motion maps to "reduced",
 * which keeps plates still (no scrubbed camera, parallax or loops).
 */
export function useStoryTier(): { tier: StoryTier; reduced: boolean; webgl: boolean } {
  const motion = useMotion();
  const quality = useDemo((s) => s.quality);
  const webgl = useSyncExternalStore(noop, capable, () => false);
  const high = useSyncExternalStore(noop, autoHigh, () => false);
  if (motion === "off") return { tier: "static", reduced: true, webgl };
  const reduced = motion === "reduced";
  if (reduced || !webgl || quality === "light") return { tier: "balanced", reduced, webgl };
  if (quality === "high" || high) return { tier: "immersive", reduced, webgl };
  return { tier: "balanced", reduced, webgl };
}
