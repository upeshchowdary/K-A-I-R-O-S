"use client";
/** One clock for the whole app: the server's time for the first paint (so the page never disagrees with itself), then this device's, moving on each minute. */
import { createContext, useContext, useEffect, useState } from "react";
const Ctx = createContext<number>(0);
export function NowProvider({ initial, still = false, children }: { initial: number; still?: boolean; children: React.ReactNode }) {
  const [now, set] = useState(initial);
  // a page kept for over half an hour hides its content until the device's own clock has put its dates right (app/layout.tsx, inside.css)
  useEffect(() => { if (still || now !== initial) delete document.documentElement.dataset.old; }, [now, initial, still]);
  useEffect(() => { if (still) return; const go = () => set(Date.now()); const first = setTimeout(go, 0); const t = setInterval(go, 60_000); const v = () => { if (!document.hidden) go(); }; document.addEventListener("visibilitychange", v); return () => { clearTimeout(first); clearInterval(t); document.removeEventListener("visibilitychange", v); }; }, [still]);
  return <Ctx.Provider value={now}>{children}</Ctx.Provider>;
}
export const useNow = () => new Date(useContext(Ctx));
/** The calendar day in India, as YYYY-MM-DD. */
export const dayIN = (d: Date | number) => new Date(Number(d) + 19_800_000).toISOString().slice(0, 10);
export const useToday = () => dayIN(useContext(Ctx));
export const addDays = (iso: string, n: number) => new Date(Date.parse(iso.slice(0, 10) + "T00:00:00Z") + n * 864e5).toISOString().slice(0, 10);
export const daysTo = (from: string, to: string) => Math.round((Date.parse(to.slice(0, 10)) - Date.parse(from.slice(0, 10))) / 864e5);
