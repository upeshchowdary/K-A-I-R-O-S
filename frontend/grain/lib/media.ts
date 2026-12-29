"use client";
/** What the screen and the reader ask for. Apart from stage.ts, so a page without scroll scenes does not download their engine. */
import { useSyncExternalStore } from "react";

const media = (q: string) => ({ sub: (cb: () => void) => { const m = matchMedia(q); m.addEventListener("change", cb); return () => m.removeEventListener("change", cb); }, get: () => matchMedia(q).matches });
export const still = media("(prefers-reduced-motion: reduce)"); const phone = media("(max-width: 760px)");
/** Phones, and any screen held upright: these get the portrait films. Keep in step with the same query in the CSS and <source> tags. */
export const UPRIGHT = "(max-width: 760px), (max-aspect-ratio: 4/5)"; const upright = media(UPRIGHT);
/** True when the reader asked for less motion. False on the server, so markup must be complete without motion. */
export const useStill = () => useSyncExternalStore(still.sub, still.get, () => false);
export const usePhone = () => useSyncExternalStore(phone.sub, phone.get, () => false);
export const useUpright = () => useSyncExternalStore(upright.sub, upright.get, () => false);
