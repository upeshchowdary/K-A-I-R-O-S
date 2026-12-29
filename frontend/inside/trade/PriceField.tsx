"use client";
/** Every mandi that reported stands as one stalk, from the lowest price to the highest, with the government's price as a line through the field. Point at it, or draw a finger across, and one mandi speaks. */
import { useMemo, useRef, type CSSProperties } from "react";
import { steps } from "../charts/kit";
import { useSeen } from "../kit";
import { above, type Mandi } from "./mandi";
import s from "./prices.module.css";

export function PriceField({ all, support, on, pick, mine, money, govt, label, ends }: { all: Mandi[]; support: number | null; on: string | null; pick: (id: string) => void; mine: string[]; money: (v: number) => string; govt: string; label: string; ends: [string, string] }) {
  const box = useRef<HTMLDivElement>(null);
  const [ref, seen] = useSeen();
  const g = useMemo(() => {
    const v = [...all.flatMap((m) => [m.now]), ...(support === null ? [] : [support])], lo = Math.min(...v), hi = Math.max(...v), room = Math.max(40, (hi - lo) * 0.28);
    const from = Math.max(0, Math.floor((lo - room) / 100) * 100), to = hi + room * 0.35;
    return { from, at: (x: number) => Math.min(100, Math.max(1.5, ((x - from) / (to - from)) * 100)), ys: steps(from, to, 4).filter((y) => y > from + (to - from) * 0.12 && y < to) };
  }, [all, support]);
  const n = all.length, i = all.findIndex((m) => m.id === on), one = all[i];
  const near = (e: React.PointerEvent) => { const r = box.current!.getBoundingClientRect(); const k = Math.min(n - 1, Math.max(0, Math.floor(((e.clientX - r.left) / r.width) * n))); if (all[k]!.id !== on) { pick(all[k]!.id); if (e.pointerType === "touch") navigator.vibrate?.(3); } };
  const key = (e: React.KeyboardEvent) => { const by = { ArrowRight: 1, ArrowUp: 1, ArrowLeft: -1, ArrowDown: -1 }[e.key]; const to = e.key === "Home" ? 0 : e.key === "End" ? n - 1 : by ? Math.min(n - 1, Math.max(0, (i < 0 ? 0 : i) + by)) : null; if (to !== null) { e.preventDefault(); pick(all[to]!.id); } };
  const x = (k: number) => ((k + 0.5) / n) * 100;
  return (
    <div ref={ref as never} className={s.field} data-seen={seen || undefined} style={{ "--w": `${Math.min(5, Math.max(2, 190 / n))}px` } as CSSProperties}>
      <div className={s.scale} aria-hidden="true">{g.ys.map((y) => <span key={y} style={{ bottom: `${g.at(y)}%` }}><b>{money(y)}</b></span>)}{g.from > 0 && <span key="ground" style={{ bottom: 0 }}><b>{money(g.from)}</b></span>}</div>
      <div ref={box} className={s.stalks} role="slider" tabIndex={0} aria-label={label} aria-valuemin={1} aria-valuemax={n} aria-valuenow={Math.max(0, i) + 1} aria-valuetext={one ? `${one.name}, ${money(one.now)}` : undefined} onKeyDown={key}
        onPointerDown={(e) => { near(e); e.currentTarget.setPointerCapture(e.pointerId); }} onPointerMove={(e) => { if (e.pointerType === "touch" || e.buttons) near(e); }}>
        {all.map((m, k) => <i key={m.id} title={m.name} data-over={(support !== null && above(m.now, support)) || undefined} data-plain={support === null || undefined} data-on={m.id === on || undefined} data-mine={mine.includes(m.id) || undefined} style={{ left: `${x(k)}%`, height: `${g.at(m.now)}%`, "--i": k } as CSSProperties} />)}
        {support !== null && <span className={s.govt} style={{ bottom: `${g.at(support)}%` }}><b>{govt}</b></span>}
        {one && <span className={s.flag} data-side={x(i) < 18 ? "left" : x(i) > 82 ? "right" : undefined} style={{ left: `${x(i)}%`, bottom: `calc(${g.at(one.now)}% + .8rem)` }} aria-hidden="true"><strong>{money(one.now)}</strong><small>{one.name}</small></span>}
      </div>
      <p className={s.ends}><span>{ends[0]}</span><span>{ends[1]}</span></p>
    </div>
  );
}
