"use client";
/** The room of the sign-in pages: the drying sheet that writes in grain, and the paper on it where you write. The room stays while the paper changes. */
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { usePathname } from "next/navigation";
import { useStill } from "@/grain/lib/media";
import { account as t } from "@/lib/i18n/account";
import type { Ways } from "@/lib/auth/server";
import type { Cloth, Said } from "./scene/cloth";
import s from "./account.module.css";

interface Room { ways: Ways; say: (lines: string[], even?: boolean) => void; tap: (el: Element | null, force?: number) => void; jolt: () => void; /** The wind takes the grain; resolves when the sheet is empty. */ leave: () => Promise<void>; email: string; setEmail: (v: string) => void }
const Ctx = createContext<Room | null>(null);
export const useRoom = () => useContext(Ctx)!;

export function Room({ ways, children }: { ways: Ways; children: ReactNode }) {
  const path = usePathname(), still = useStill(), [email, setEmail] = useState(""), [said, setSaid] = useState<Said>({ lines: [] }), [ready, setReady] = useState(false);
  const host = useRef<HTMLDivElement>(null), word = useRef<HTMLParagraphElement>(null), cloth = useRef<Cloth | null>(null), wake = useRef(() => {}), last = useRef<Said>({ lines: [] });
  const say = useCallback((lines: string[], even = false) => { last.current = { lines, even }; setSaid(last.current); cloth.current?.say(last.current); wake.current(); }, []);
  const tap = useCallback((el: Element | null, force = 1) => { const b = el?.getBoundingClientRect(), h = host.current?.getBoundingClientRect(); if (!b || !h) return; const narrow = b.width > h.width * 0.7; cloth.current?.tap(narrow ? h.width * (0.25 + Math.random() * 0.5) : b.left - h.left - 40, narrow ? h.height : b.top - h.top + b.height / 2, force); wake.current(); }, []);
  const jolt = useCallback(() => { cloth.current?.jolt(); wake.current(); }, []);
  const leave = useCallback(async () => { if (!cloth.current || still) return; cloth.current.blow(); wake.current(); await new Promise((r) => setTimeout(r, 850)); }, [still]);

  useEffect(() => {
    const box = host.current, w = word.current; if (!box || !w) return; let dead = false, raf = 0, clean = () => {};
    const start = async () => {
      const [{ Lens }, { Cloth }] = await Promise.all([import("@/grain/lib/grains"), import("./scene/cloth")]); if (dead) return; const lens = await Lens.open(box, matchMedia("(max-width: 860px)").matches ? 2 : 1.5); if (!lens) return; if (dead) { lens.dispose(); return; }
      const c = new Cloth(lens, matchMedia("(max-width: 860px)").matches ? 2600 : 4200); c.calm = still; clean = () => { cancelAnimationFrame(raf); c.dispose(); cloth.current = null; };
      try { await Promise.all([c.load(), document.fonts.load('700 40px "Archivo Variable"')]); } catch { if (!dead) { clean(); clean = () => {}; } return; } if (dead) return;
      const fit = () => { const b = box.getBoundingClientRect(), r = w.getBoundingClientRect(); if (b.width < 2) return; c.arrange({ w: b.width, h: b.height, unit: Math.max(7.5, Math.min(18, r.width / 56)), box: { x: r.left - b.left, y: r.top - b.top, w: r.width, h: r.height } }); };
      const draw = (now: number) => { raf = 0; if (document.hidden) return; if (c.frame(now)) raf = requestAnimationFrame(draw); };
      wake.current = () => { if (!raf) raf = requestAnimationFrame(draw); }; c.say(last.current); fit(); c.pour(); cloth.current = c; setReady(true); wake.current();
      let W = box.clientWidth, H = box.clientHeight; const ro = new ResizeObserver(() => { if (box.clientWidth === W && Math.abs(box.clientHeight - H) < 90) return; W = box.clientWidth; H = box.clientHeight; fit(); wake.current(); }); ro.observe(box);
      let px = 0, py = 0, pt = 0; const hand = (e: PointerEvent) => { const b = box.getBoundingClientRect(), x = e.clientX - b.left, y = e.clientY - b.top, dt = (e.timeStamp - pt) / 1000; if (pt && dt > 0.001 && dt < 0.12 && !(e.target as Element).closest?.("[data-paper]")) { c.stroke(px, py, x, y, dt); wake.current(); } px = x; py = y; pt = e.timeStamp; };
      const seen = () => wake.current(); addEventListener("pointermove", hand, { passive: true }); document.addEventListener("visibilitychange", seen); const was = clean; clean = () => { ro.disconnect(); removeEventListener("pointermove", hand); document.removeEventListener("visibilitychange", seen); was(); };
    };
    void start(); return () => { dead = true; wake.current = () => {}; clean(); setReady(false); };
  }, [still]);

  // "Back" from Google or from the farm brings this page as it was left, with its buttons still busy: read it again
  useEffect(() => { const back = (e: PageTransitionEvent) => { if (e.persisted) location.reload(); }; addEventListener("pageshow", back); return () => removeEventListener("pageshow", back); }, []);

  const room = useMemo<Room>(() => ({ ways, say, tap, jolt, leave, email, setEmail }), [ways, say, tap, jolt, leave, email]);
  return (
    <Ctx value={room}>
      <div className={s.room}>
        <div ref={host} className={s.cloth} aria-hidden="true"><p ref={word} className={s.word} data-ready={ready || undefined} data-even={said.even || undefined}>{said.lines.map((l, i) => <span key={i}>{l}</span>)}</p></div>
        <header>{/* eslint-disable-next-line @next/next/no-html-link-for-pages -- a real page load, so these pages leave their styles behind */}
        <a className={s.tag} href="/" aria-label={t.home}>{/* eslint-disable-next-line @next/next/no-img-element -- the logo exactly as supplied */}
          <img src="/brand/kairos-logo-480.webp" alt="" width={480} height={160} /></a></header>
        <Paper key="paper" on={path}>{children}</Paper>
      </div>
    </Ctx>
  );
}

/** The paper hangs from the top edge, as long as what is written on it, and grows or draws back when that changes. */
function Paper({ children, on }: { children: ReactNode; on: string }) {
  const paper = useRef<HTMLElement>(null), inner = useRef<HTMLDivElement>(null);
  useEffect(() => { const el = inner.current!, p = paper.current!; let first = true; const ro = new ResizeObserver(() => { p.style.setProperty("--long", `${el.offsetHeight}px`); if (first) { first = false; requestAnimationFrame(() => { p.dataset.moves = ""; }); } }); ro.observe(el); return () => ro.disconnect(); }, []);
  return <main ref={paper} className={s.paper} data-paper="" data-on={on}><div ref={inner} className={s.inner}>{children}</div></main>;
}
