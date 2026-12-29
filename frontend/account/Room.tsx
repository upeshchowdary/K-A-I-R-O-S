"use client";
/** The room of the sign-in pages: a field before sunrise, and a white panel beside it where you write. The sun comes up as you get on. The room stays while the panel changes. */
import Link from "next/link";
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { usePathname, useSearchParams } from "next/navigation";
import { useStill } from "@/grain/lib/media";
import { account as t } from "@/lib/i18n/account";
import type { Ways } from "@/lib/auth/server";
import type { Field } from "./scene/field";
import s from "./account.module.css";

interface Room {
  ways: Ways; email: string; setEmail: (v: string) => void;
  /** 0 is before sunrise, 0.5 the sun just up, 1 full morning. */
  sun: (light: number, seconds?: number) => void;
  /** Something was not right: a cloud passes over the field. */
  cloud: () => void;
  /** Signed in: full morning, the panel steps aside and the way leads into the field. Resolves when the next page may be asked for. */
  leave: () => Promise<void>; done: boolean;
}
const Ctx = createContext<Room | null>(null);
export const useRoom = () => useContext(Ctx)!;
/** Lets the sun follow what is on the panel. */
export function useSun(light: number, seconds?: number) { const { sun } = useRoom(); useEffect(() => sun(light, seconds), [sun, light, seconds]); }
export const goes = (path: string, to?: string | null) => (to ? `${path}?to=${encodeURIComponent(to)}` : path);
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

export function Room({ ways, children }: { ways: Ways; children: ReactNode }) {
  const path = usePathname(), still = useStill(), [email, setEmail] = useState(""), [done, setDone] = useState(false), [away, setAway] = useState(false), [view, setView] = useState<"wait" | "live" | "none">("wait");
  const host = useRef<HTMLDivElement>(null), panel = useRef<HTMLElement>(null), field = useRef<Field | null>(null), wake = useRef(() => {}), at = useRef(0.5);
  const sun = useCallback((light: number, seconds = 1.4) => { at.current = light; field.current?.light(light, seconds); wake.current(); }, []);
  const cloud = useCallback(() => { field.current?.cloud(); wake.current(); }, []);
  const leave = useCallback(async () => { setDone(true); sun(1, 1.1); await wait(still ? 250 : 620); setAway(true); field.current?.walk(); wake.current(); if (!still) await wait(640); }, [still, sun]);

  useEffect(() => {
    const box = host.current; if (!box) return; let dead = false, raf = 0, clean = () => {};
    const start = async () => {
      const thrifty = (navigator as { connection?: { saveData?: boolean } }).connection?.saveData, small = matchMedia("(max-width: 860px)").matches;
      const f = thrifty ? null : await import("./scene/field").then(({ Field }) => Field.open(box, small)).catch(() => null); if (dead) { f?.dispose(); return; } if (!f) { setView("none"); return; }
      let seen = true, used = performance.now();
      const fit = () => { const b = box.getBoundingClientRect(), p = panel.current!.getBoundingClientRect(); if (b.width > 1) f.fit(b.width, b.height, p.left > b.left + 80 ? (p.left - b.left) / b.width : 1); };
      // nobody has touched the page for two minutes: the wind rests, and so does the battery
      const draw = (now: number) => { raf = 0; if (document.hidden || !seen || now - used > 120_000) return; if (f.frame(now)) raf = requestAnimationFrame(draw); };
      wake.current = () => { used = performance.now(); if (!raf) raf = requestAnimationFrame(draw); };
      f.calm = still; field.current = f; fit(); f.light(at.current, 3.2); wake.current(); setView("live");
      const ro = new ResizeObserver(() => { fit(); wake.current(); }); ro.observe(box); const io = new IntersectionObserver(([e]) => { seen = !!e?.isIntersecting; if (seen) wake.current(); }); io.observe(box);
      const hand = (e: PointerEvent) => { if (e.pointerType === "mouse") f.look((e.clientX / innerWidth - 0.5) * 0.009, (e.clientY / innerHeight - 0.5) * 0.006); wake.current(); }, back = () => wake.current();
      addEventListener("pointermove", hand, { passive: true }); addEventListener("keydown", back); document.addEventListener("visibilitychange", back);
      const lost = () => setView("none"); f.canvas.addEventListener("webglcontextlost", lost);
      clean = () => { cancelAnimationFrame(raf); ro.disconnect(); io.disconnect(); removeEventListener("pointermove", hand); removeEventListener("keydown", back); document.removeEventListener("visibilitychange", back); f.canvas.removeEventListener("webglcontextlost", lost); field.current = null; f.dispose(); };
    };
    void start(); return () => { dead = true; wake.current = () => {}; clean(); };
  }, [still]);

  // "Back" from Google or from the farm brings this page as it was left, with its buttons still busy: read it again
  useEffect(() => { const back = (e: PageTransitionEvent) => { if (e.persisted) location.reload(); }; addEventListener("pageshow", back); return () => removeEventListener("pageshow", back); }, []);

  const room = useMemo<Room>(() => ({ ways, email, setEmail, sun, cloud, leave, done }), [ways, email, sun, cloud, leave, done]);
  return (
    <Ctx value={room}>
      <div className={s.room} data-away={away || undefined}>
        <div ref={host} className={s.field} data-view={view} aria-hidden="true">
          {/* eslint-disable-next-line @next/next/no-img-element -- lies exactly under the live picture, which next/image cannot promise */}
          <img src={view === "none" ? "/account/field-sun.avif" : "/account/field-dawn.avif"} alt="" fetchPriority="high" />
        </div>
        <main ref={panel} className={s.panel} data-panel="">
          <div className={s.top}>
            {/* eslint-disable-next-line @next/next/no-html-link-for-pages -- a real page load, so these pages leave their styles behind */}
            <a className={s.logo} href="/" aria-label={t.home}>{/* eslint-disable-next-line @next/next/no-img-element -- the logo exactly as supplied */}
              <img src="/brand/kairos-logo-480.webp" alt="" width={480} height={160} /></a>
            {ways.open && <Switch path={path} />}
          </div>
          <div className={s.body} key={path}>{children}</div>
          <p className={s.foot}><a href="/privacy">{t.privacy}</a></p>
        </main>
      </div>
    </Ctx>
  );
}

/** Sign in or create an account. The mark slides to where you are; on the other pages it rests out of sight. */
function Switch({ path }: { path: string }) {
  const to = useSearchParams().get("to"), at = path === "/sign-in" ? 0 : path === "/sign-up" ? 1 : -1;
  return (
    <nav className={s.switch} aria-label={t.switch.label} data-at={at}>
      <i aria-hidden="true" />
      <Link href={goes("/sign-in", to)} aria-current={at === 0 ? "page" : undefined}>{t.switch.in}</Link>
      <Link href={goes("/sign-up", to)} aria-current={at === 1 ? "page" : undefined}>{t.switch.up}</Link>
    </nav>
  );
}
