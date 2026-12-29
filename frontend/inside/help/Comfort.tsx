"use client";
/** Text size and movement, for the whole inside. Shell.tsx mounts <Comfort /> once and gives MotionConfig what useStill() says. */
import { useEffect, useSyncExternalStore } from "react";
import { useDemo } from "@/lib/store";
import "./comfort.css";

const ASKS = "(prefers-reduced-motion: reduce)";
const listen = (f: () => void) => { const m = matchMedia(ASKS); m.addEventListener("change", f); return () => m.removeEventListener("change", f); };
/** True when things should not move: the phone asks for it, or it was chosen in Settings. */
export function useStill() {
  const mine = useDemo((s) => s.motion), phone = useSyncExternalStore(listen, () => matchMedia(ASKS).matches, () => false);
  return phone || mine === "reduced" || mine === "off";
}
/** The same for a drawing that is not React: ask once, when it starts. */
export const isStill = () => { const m = useDemo.getState().motion; return matchMedia(ASKS).matches || m === "reduced" || m === "off"; };

export function Comfort() {
  const still = useStill(), font = useDemo((s) => s.fontSize);
  useEffect(() => { const h = document.documentElement; h.dataset.font = font; h.dataset.motion = still ? "reduced" : "full"; }, [still, font]);
  return null;
}
