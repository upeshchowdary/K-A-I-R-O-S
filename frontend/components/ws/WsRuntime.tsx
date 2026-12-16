"use client";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useLayoutEffect, useRef } from "react";
import { useMotion } from "@/components/layout/Prefs";
import { dyeForPath, DYE_RGB } from "./dye";

const useIsoLayout = typeof window === "undefined" ? useEffect : useLayoutEffect;

/**
 * Workspace runtime. It (1) marks <html> with data-ws / data-dye so styles/dye.css applies only here, including to
 * portalled dialogs, (2) gives every control the pointer position its dye soaks in from, and (3) floods the screen
 * parcel by parcel when a pointer click moves to another page.
 */
export function WsRuntime() {
  const pathname = usePathname() ?? "/app/today";
  const dye = dyeForPath(pathname);
  useIsoLayout(() => {
    const h = document.documentElement;
    h.dataset.ws = "";
    h.dataset.dye = dye;
  }, [dye]);
  useIsoLayout(() => () => {
    const h = document.documentElement;
    delete h.dataset.ws;
    delete h.dataset.dye;
  }, []);

  useEffect(() => {
    const on = (e: PointerEvent) => {
      const el = (e.target as Element | null)?.closest?.<HTMLElement>(".btn");
      if (!el || (e.type === "pointerover" && el.contains(e.relatedTarget as Node | null))) return;
      const r = el.getBoundingClientRect();
      el.style.setProperty("--rx", `${e.clientX - r.left}px`);
      el.style.setProperty("--ry", `${e.clientY - r.top}px`);
    };
    document.addEventListener("pointerover", on, { passive: true });
    document.addEventListener("pointerdown", on, { passive: true });
    return () => { document.removeEventListener("pointerover", on); document.removeEventListener("pointerdown", on); };
  }, []);

  return (
    <>
      {/* runs while the document is parsed, so the first paint is already dyed; inert on client navigation, where the effect does it */}
      <script suppressHydrationWarning type={typeof window === "undefined" ? "text/javascript" : "text/plain"} dangerouslySetInnerHTML={{ __html: `document.documentElement.dataset.ws="";document.documentElement.dataset.dye=${JSON.stringify(dye)}` }} />
      <Flood pathname={pathname} />
    </>
  );
}

type Pt = [number, number];
interface Parcel { v: Pt[]; near: number; delay: number }
const COVER = 240, SPREAD = 150, OPEN = 340, OPEN_SPREAD = 190, STUCK = 1600;
const ease = (t: number) => 1 - (1 - t) ** 3;
const clamp01 = (t: number) => (t < 0 ? 0 : t > 1 ? 1 : t);

/** Irregular field plan covering the viewport; each parcel fills from the corner nearest the click. */
function plan(w: number, h: number, ox: number, oy: number): Parcel[] {
  const cols = w < 768 ? 4 : 8, rows = w < 768 ? 7 : 5;
  const rnd = (i: number, j: number, k: number) => { const s = Math.sin(i * 127.1 + j * 311.7 + k * 74.7) * 43758.5453; return s - Math.floor(s) - 0.5; };
  const at = (i: number, j: number): Pt => [
    ((i + (i > 0 && i < cols ? rnd(i, j, 1) * 0.5 : 0) + (i === 0 ? -0.1 : i === cols ? 0.1 : 0)) / cols) * w,
    ((j + (j > 0 && j < rows ? rnd(i, j, 2) * 0.42 : 0) + (j === 0 ? -0.1 : j === rows ? 0.1 : 0)) / rows) * h,
  ];
  const far = Math.hypot(Math.max(ox, w - ox), Math.max(oy, h - oy));
  const out: Parcel[] = [];
  for (let j = 0; j < rows; j++) for (let i = 0; i < cols; i++) {
    const v = [at(i, j), at(i + 1, j), at(i + 1, j + 1), at(i, j + 1)];
    const dist = v.map(([x, y]) => Math.hypot(x - ox, y - oy));
    const near = dist.indexOf(Math.min(...dist));
    out.push({ v, near, delay: dist[near]! / far });
  }
  return out;
}

function Flood({ pathname }: { pathname: string }) {
  const ref = useRef<HTMLCanvasElement>(null);
  const router = useRouter();
  const pref = useMotion();
  const arrived = useRef<string>(pathname);
  useEffect(() => { arrived.current = pathname; }, [pathname]);

  useEffect(() => {
    if (pref !== "full") return;
    const canvas = ref.current;
    const ctx = canvas?.getContext("2d");
    if (!canvas || !ctx) return;
    let raf = 0;
    let busy = false;

    const run = (href: string, target: string, ox: number, oy: number) => {
      busy = true;
      const w = window.innerWidth, h = window.innerHeight, dpr = Math.min(window.devicePixelRatio || 1, 1.5);
      canvas.width = w * dpr; canvas.height = h * dpr;
      canvas.dataset.on = "";
      const [ground, lip] = DYE_RGB[dyeForPath(target)];
      const parcels = plan(w, h, ox, oy);
      let start = 0, opened = 0, pushed = false;
      const shape = (p: Parcel, t: number, pivot: number) => {
        const [px, py] = p.v[pivot]!;
        ctx.beginPath();
        p.v.forEach(([x, y], i) => { const X = px + (x - px) * t, Y = py + (y - py) * t; if (i) ctx.lineTo(X, Y); else ctx.moveTo(X, Y); });
        ctx.closePath();
      };
      const frame = (now: number) => {
        if (!start) start = now;
        const t = now - start;
        ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
        ctx.clearRect(0, 0, w, h);
        if (!pushed) {
          let done = true;
          for (const p of parcels) {
            const k = clamp01((t - p.delay * SPREAD) / COVER);
            if (k < 1) done = false;
            if (k <= 0) continue;
            ctx.fillStyle = lip; shape(p, clamp01(ease(k) + 0.1), p.near); ctx.fill();
            ctx.fillStyle = ground; ctx.strokeStyle = ground; ctx.lineWidth = 1.5; shape(p, ease(k), p.near); ctx.fill(); if (k === 1) ctx.stroke();
          }
          if (done) { pushed = true; start = now; router.push(href); }
        } else {
          if (!opened) {
            ctx.fillStyle = ground; ctx.fillRect(0, 0, w, h);
            if (arrived.current === target || t > STUCK) { opened = now + 30; window.scrollTo({ top: window.location.hash ? window.scrollY : 0, behavior: "instant" }); }
          } else {
            const o = now - opened;
            let done = true;
            for (const p of parcels) {
              const k = clamp01((o - p.delay * OPEN_SPREAD) / OPEN);
              if (k >= 1) continue;
              done = false;
              ctx.fillStyle = ground; ctx.strokeStyle = ground; ctx.lineWidth = 1.5;
              shape(p, 1 - ease(k), (p.near + 2) % 4); ctx.fill(); if (k === 0) ctx.stroke();
            }
            if (done) { delete canvas.dataset.on; busy = false; return; }
          }
        }
        raf = requestAnimationFrame(frame);
      };
      raf = requestAnimationFrame(frame);
    };

    const onClick = (e: MouseEvent) => {
      // pointer clicks only: keyboard navigation stays instant
      if (e.defaultPrevented || e.button !== 0 || e.detail === 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
      const a = (e.target as Element | null)?.closest?.("a[href]"); // may be an SVG link, whose .href is not a string
      if (!a || a.getAttribute("target") || a.hasAttribute("download")) return;
      const url = new URL(a.getAttribute("href")!, window.location.href);
      if (url.origin !== window.location.origin || !url.pathname.startsWith("/app/") || url.pathname === window.location.pathname) return;
      e.preventDefault(); // next/link sees this and leaves the navigation to us
      if (busy) return;
      run(url.pathname + url.search + url.hash, url.pathname, e.clientX, e.clientY);
    };
    document.addEventListener("click", onClick, true);
    return () => { document.removeEventListener("click", onClick, true); cancelAnimationFrame(raf); delete canvas.dataset.on; };
  }, [pref, router]);

  return <canvas ref={ref} className="flood" aria-hidden />;
}
