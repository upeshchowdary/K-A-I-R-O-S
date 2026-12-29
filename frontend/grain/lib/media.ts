"use client";
/** What the screen and the reader ask for. Apart from stage.ts, so a page without scroll scenes does not download their engine. */
import { useSyncExternalStore } from "react";

const media = (q: string) => ({ sub: (cb: () => void) => { const m = matchMedia(q); m.addEventListener("change", cb); return () => m.removeEventListener("change", cb); }, get: () => matchMedia(q).matches });
export const still = media("(prefers-reduced-motion: reduce)"); const phone = media("(max-width: 760px)");
/** Phones and tablets. There the browser itself carries the page to its clear stops (`Stops` in ui.tsx): that movement is made apart from the page's own work, so nothing the page is busy with can hold it up. */
export const touch = () => matchMedia("(pointer: coarse)").matches;
/** Phones, and any screen held upright: these get the portrait films. Keep in step with the same query in the CSS and <source> tags. */
export const UPRIGHT = "(max-width: 760px), (max-aspect-ratio: 4/5)"; const upright = media(UPRIGHT);
/** True when the reader asked for less motion. False on the server, so markup must be complete without motion. */
export const useStill = () => useSyncExternalStore(still.sub, still.get, () => false);
export const usePhone = () => useSyncExternalStore(phone.sub, phone.get, () => false);
/** False in the first moment on a phone, when the page still wears the markup of the server: a scene that starts then fetches the films of a wide screen and starts again. */
export const settled = (o: { phone?: boolean; upright?: boolean; still?: boolean }) => (o.phone ?? phone.get()) === phone.get() && (o.upright ?? upright.get()) === upright.get() && (o.still ?? still.get()) === still.get();
export const useUpright = () => useSyncExternalStore(upright.sub, upright.get, () => false);
