"use client";
/** Eighty grains: the sale of one season, counted out by hand on the drying sheet. Every figure comes from SEASON. */
import { useEffect, useRef, useState } from "react";
import { rupee, SEASON } from "../../lib/facts";
import { clamp01, frameTime, pinOf, ramp, scrollNear, settled, usePhone, useStage, useStill } from "../../lib/stage";
import { prepare } from "../../lib/prepare";
import { Stops } from "../../ui";
import type { Table } from "./engine";
import type { Spot } from "./table";
import css from "./ledger.module.css";

const REST = "0.12 0.715 1";
/** One grain stands for this many rupees. */
const EACH = 1000;
const TOTAL = Math.round(SEASON.sold / EACH), KEPT = SEASON.kept;
const COSTS = SEASON.costs.filter((c) => c.rupees > 0).map((c) => ({ ...c, grains: Math.round(c.rupees / EACH), share: Math.round((c.rupees / SEASON.sold) * 100) }));
const ONES = ["", "one", "two", "three", "four", "five", "six", "seven", "eight", "nine", "ten", "eleven", "twelve", "thirteen", "fourteen", "fifteen", "sixteen", "seventeen", "eighteen", "nineteen"], TENS = ["", "", "twenty", "thirty", "forty", "fifty", "sixty", "seventy", "eighty", "ninety"];
const inWords = (n: number) => { const w = n < 20 ? ONES[n]! : n < 100 ? TENS[Math.floor(n / 10)]! + (n % 10 ? `-${ONES[n % 10]}` : "") : String(n); return w.charAt(0).toUpperCase() + w.slice(1); };
/** Scroll marks for the words; the grains keep the same time (see MARK and HAND). */
const row = (k: number) => 0.19 + ((k * 0.72) / COSTS.length) * 0.71;
const ALL_OUT = 0.71;

export function Ledger() {
  const root = useRef<HTMLElement>(null), pin = useRef<HTMLDivElement>(null), host = useRef<HTMLDivElement>(null), sheet = useRef<HTMLElement>(null), head = useRef<HTMLHeadingElement>(null), list = useRef<HTMLOListElement>(null), end = useRef<HTMLDivElement>(null), home = useRef<HTMLElement>(null);
  const table = useRef<Table | null>(null), p = useRef(0), on = useRef(false), wake = useRef<() => void>(() => {});
  const still = useStill(), phone = usePhone(); const [flat, setFlat] = useState(false); const [open, setOpen] = useState(-1); const [tries, setTry] = useState(0); /* the phone took the graphics away: ask again */ const calm = still || flat;

  const words = (v: number) => {
    const set = (e: HTMLElement | null, o: number, y: number) => { if (!e) return; e.style.opacity = o.toFixed(3); e.style.transform = `translate3d(0,${y.toFixed(1)}px,0)`; e.style.visibility = o < 0.004 ? "hidden" : "visible"; };
    const out = ramp(v, 0.165, 0.195); set(head.current, 1 - out, -46 * out);
    const gone = ramp(v, 0.725, 0.765);
    [...(list.current?.children ?? [])].forEach((li, k) => { const i = ramp(v, row(k), row(k) + 0.03); set(li.firstElementChild as HTMLElement, i * (1 - gone), (1 - i) * 18); (li as HTMLElement).style.pointerEvents = i > 0.6 && gone < 0.4 ? "auto" : "none"; });
    const i = ramp(v, 0.795, 0.85); set(end.current, i, (1 - i) * 30);
  };
  useStage(root, (v, seen) => { p.current = v; on.current = seen; if (!calm) words(v); wake.current(); }, true);

  useEffect(() => {
    const box = pin.current, h = host.current; if (!box || !h || flat || !settled({ phone, still })) return; let dead = false, raf = 0, clean = () => {};
    const start = async () => {
      const kit = await Promise.all([import("../../lib/grains"), import("./engine")]).catch(() => null); if (dead) return; if (!kit) { setFlat(true); return; } const [{ Lens }, { Table }] = kit;
      const lens = await Lens.open(h, undefined, () => { if (!dead) setTry((n) => (n < 3 ? n + 1 : n)); }); if (dead) { lens?.dispose(); return; } if (!lens) { setFlat(true); return; }
      const t = new Table(lens); table.current = t; clean = () => { cancelAnimationFrame(raf); t.dispose(); table.current = null; };
      try { await t.load(TOTAL); } catch { if (!dead) setFlat(true); return; } if (dead) return;
      const fit = async () => {
        const r = box.getBoundingClientRect(), W = r.width, H = r.height, cx = r.left + W / 2, cy = r.top + H / 2; lens.resize(W, H); if (!list.current) return;
        const slots = [...list.current.querySelectorAll<HTMLElement>("[data-slot]")]; const unit = slots[0]?.offsetHeight ?? 60; let seed = 3; const rnd = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647 - 0.5; };
        const rows: Spot[][] = slots.map((s, k) => { const b = s.getBoundingClientRect(), n = COSTS[k]!.grains, step = parseFloat(getComputedStyle(s).getPropertyValue("--pitch")) || 0.42; return Array.from({ length: n }, (_, j) => ({ x: (b.left - cx) / unit + (j + 0.5) * step + rnd() * 0.035, y: -(b.top + b.height / 2 - cy) / unit + rnd() * 0.07, yaw: Math.PI / 2 + rnd() * 0.13 })); });
        const field = phone ? { x0: (-W / 2 + 20) / unit, x1: (W / 2 - 20) / unit, y0: (-H / 2 + 34) / unit, y1: (H * 0.16) / unit } : { x0: (-W * 0.055) / unit, x1: (W / 2 - 60) / unit, y0: (-H / 2 + 56) / unit, y1: (H / 2 - 118) / unit };
        const b = calm ? home.current?.getBoundingClientRect() : undefined, zoom = phone ? 1.3 : 1.62, gx = phone ? 0 : W * 0.262, gy = phone ? -H * 0.16 : -H * 0.015, r0 = phone ? 2.15 : 2.35;
        const ready = await t.arrange({ unit, zoom, pan: [gx - (phone ? 0 : (W * 0.2) / zoom), gy - (phone ? (-H * 0.135) / zoom : (-H * 0.02) / zoom)], plan: { total: TOTAL, rows, field, above: phone, away: (W * 1.05) / unit, still: calm, home: b ? { x: (b.left + b.width / 2 - cx) / unit, y: -(b.top + b.height / 2 - cy) / unit, r: r0 } : { x: gx / unit, y: gy / unit, r: r0 } } }); if (ready && !dead) { t.invalidate(); wake.current(); }
      };
      let idle = 0; const draw = () => { // in the same frame as the words
        cancelAnimationFrame(raf); raf = 0; if (!on.current && !calm) return; const now = frameTime(), v = t.view(p.current), m = `translate3d(${(-v.x * v.scale).toFixed(2)}px,${(v.y * v.scale).toFixed(2)}px,0) scale(${v.scale.toFixed(5)})`; if (sheet.current && !calm) sheet.current.style.transform = m;
        const busy = t.frame(p.current, now); idle = busy ? 0 : idle + 1; if (idle < 2) raf = requestAnimationFrame(draw);
      };
      wake.current = () => { idle = 0; draw(); };
      await document.fonts.ready; if (dead) return; await fit(); if (dead) return; if (!on.current && !calm) t.frame(0.05, performance.now()); /* once, unseen: everything the graphics chip has to do for the first time is done now */ let w = box.clientWidth, hh = box.clientHeight;
      const ro = new ResizeObserver(() => { if (Math.abs(box.clientWidth - w) < 1 && Math.abs(box.clientHeight - hh) < (phone ? 90 : 1)) return; w = box.clientWidth; hh = box.clientHeight; void fit(); }); ro.observe(box);
      const was = clean; clean = () => { ro.disconnect(); was(); };
    }; const unready = calm ? (void start(), () => {}) : prepare(root.current!, start);
    return () => { dead = true; unready(); wake.current = () => {}; clean(); };
  }, [calm, flat, phone, still, tries]);

  const show = (k: number) => { setOpen(k); table.current?.hover(k); wake.current(); };
  const reach = (k: number) => {
    show(k); if (calm || !root.current || (p.current > row(k) + 0.03 && p.current < 0.72)) return;
    const r = root.current.getBoundingClientRect(), y = r.top + scrollY + ALL_OUT * (r.height - pinOf(root.current)); scrollNear(y);
  };

  return (
    <section id="ledger" data-rest={REST} ref={root} className={`g-stage ${css.stage} ${calm ? css.calm : ""} ${flat ? css.bare : ""}`} aria-labelledby="ledger-title">
      <div key={calm ? "calm" : "moving"} ref={pin} className={calm ? css.plain : `g-pin ${css.pin}`}>
        <picture ref={sheet} className={css.sheet}>
          <source media="(max-width: 760px)" srcSet="/grain/ledger/sheet-tall.webp" />
          <img src="/grain/ledger/sheet.webp" alt="" loading="lazy" decoding="async" />
        </picture>
        <div ref={host} className={css.host} />
        <div className={`g-wrap ${css.words}`}>
          <h2 id="ledger-title" ref={head} className={`g-title ${css.head}`}>{inWords(TOTAL)} grains. Each one is {rupee(EACH)} of the crop this farm sold.</h2>
          <ol ref={list} className={css.rows}>
            {COSTS.map((c, k) => (
              <li key={c.id} style={{ "--n": c.grains } as React.CSSProperties} data-open={open === k} onPointerEnter={(e) => e.pointerType === "mouse" && show(k)} onPointerLeave={(e) => e.pointerType === "mouse" && show(-1)}>
                <button type="button" className={css.label} onFocus={() => reach(k)} onBlur={() => show(-1)} onClick={() => show(open === k && phone ? -1 : k)}>
                  <span className={css.name}>{c.label}</span>
                  <span className={`g-num ${css.sum}`}>{rupee(c.rupees)}<span className={css.share}>{c.share}% of the sale</span></span>
                </button>
                <i data-slot className={css.slot} />
              </li>
            ))}
          </ol>
          <div ref={end} className={css.end}>
            <p className={`g-title ${css.kept}`}><span className="g-num">{rupee(KEPT)}</span> stayed home.</p>
            <p className={`g-lead ${css.why}`}>KAIROS keeps this count all season, from the first bag of seed, so the last figure is never a surprise.</p>
            <span className="g-status" data-kind="sample">Sample farm, kharif 2026</span>
          </div>
          {calm ? <i ref={home} className={css.home} /> : null}
        </div>
        <table className="g-sr">
          <caption>What the sample farm sold in kharif 2026, what it paid and what it kept</caption>
          <thead><tr><th scope="col">Item</th><th scope="col">Rupees</th><th scope="col">Share of the sale</th></tr></thead>
          <tbody>
            <tr><th scope="row">Paddy sold, {SEASON.quintals} quintals</th><td>{rupee(SEASON.sold)}</td><td>100%</td></tr>
            {COSTS.map((c) => <tr key={c.id}><th scope="row">{c.label}</th><td>{rupee(c.rupees)}</td><td>{c.share}%</td></tr>)}
            <tr><th scope="row">Kept</th><td>{rupee(KEPT)}</td><td>{Math.round(clamp01(KEPT / SEASON.sold) * 100)}%</td></tr>
          </tbody>
        </table>
      </div>
      {calm ? null : <Stops at={REST} />}
    </section>
  );
}
