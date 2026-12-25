"use client";
/** What every chart shares: its measured width, clean axis steps, the reading that follows the pointer, and the table behind it. */
import { useCallback, useId, useRef, useState, type ReactNode } from "react";
import { useI18n } from "@/lib/i18n";
import { Card } from "../ui";
import s from "./charts.module.css";

/** The drawing fills whatever room its card has. The table view takes the plot away and brings it back, so the watcher follows the element, not the mount. */
export function useSize() {
  const [size, setSize] = useState({ w: 0, h: 0 });
  const watch = useRef<ResizeObserver | null>(null);
  const ref = useCallback((el: HTMLDivElement | null) => {
    watch.current?.disconnect();
    if (!el) return;
    watch.current = new ResizeObserver(([e]) => setSize({ w: Math.round(e!.contentRect.width), h: Math.round(e!.contentRect.height) }));
    watch.current.observe(el);
  }, []);
  return [ref, size.w, size.h] as const;
}
/** Three to five round steps that cover the data. */
export function steps(lo: number, hi: number, want = 4) {
  const raw = (hi - lo) / want;
  const p = 10 ** Math.floor(Math.log10(raw));
  const by = [1, 2, 2.5, 5, 10].map((m) => m * p).find((x) => x >= raw)!;
  const out: number[] = [];
  for (let v = Math.floor(lo / by) * by; v <= hi + by * 0.999; v += by) out.push(Math.round(v * 100) / 100);
  return out;
}
/** A card with a chart. The same figures are one press away as a table. */
export function ChartCard({ id, title, note, aside, table, children, className, href }: { id: string; title: string; note?: ReactNode; aside?: ReactNode; table: { head: string[]; rows: (string | number)[][] }; children: ReactNode; className?: string; href?: string }) {
  const { d } = useI18n();
  const t = d.inside.today;
  const [open, setOpen] = useState(false);
  const tid = useId();
  return (
    <Card id={id} title={title} className={`${s.card} ${className ?? ""}`} href={href}>
      {note && <p className={s.note}>{note}</p>}
      <div className={s.tools}>{aside}<button type="button" className={s.swap} aria-pressed={open} aria-controls={tid} onClick={() => setOpen(!open)}>{open ? t.asChart : t.asTable}</button></div>
      <div id={tid} className={s.body}>
        {open ? (
          <div className={s.scroll} tabIndex={0} role="region" aria-label={title}><table className={s.table}><thead><tr>{table.head.map((h) => <th key={h} scope="col">{h}</th>)}</tr></thead><tbody>{table.rows.map((r, i) => <tr key={i}>{r.map((c, k) => (k ? <td key={k}>{c}</td> : <th key={k} scope="row">{c}</th>))}</tr>)}</tbody></table></div>
        ) : children}
      </div>
    </Card>
  );
}
/** The reading beside the pointer. It stays inside the chart and never catches the pointer itself. */
export function Tip({ x, y, width, children }: { x: number; y: number; width: number; children: ReactNode }) {
  const right = x > width / 2;
  return <div className={s.tip} style={{ transform: `translate(${right ? x - 14 : x + 14}px, ${y}px) translateX(${right ? "-100%" : "0"})` }}>{children}</div>;
}
export const Key = ({ kind = "line", tone, children }: { kind?: "line" | "dash" | "bar"; tone: string; children: ReactNode }) => <span className={s.key}><i data-kind={kind} style={{ "--tone": tone } as React.CSSProperties} />{children}</span>;
/** Turn a pointer into the nearest place on the chart; arrows do the same from the keyboard. */
export function scrub(n: number, xs: number[], at: number | null, set: (i: number | null) => void) {
  return {
    onPointerMove: (e: React.PointerEvent<HTMLElement>) => { const px = e.clientX - e.currentTarget.getBoundingClientRect().left; let best = 0; xs.forEach((x, i) => { if (Math.abs(x - px) < Math.abs(xs[best]! - px)) best = i; }); set(best); },
    onPointerLeave: () => set(null),
    onBlur: () => set(null),
    onKeyDown: (e: React.KeyboardEvent) => { const by = e.key === "ArrowRight" ? 1 : e.key === "ArrowLeft" ? -1 : 0; if (by) { e.preventDefault(); set(Math.min(n - 1, Math.max(0, (at ?? (by > 0 ? -1 : n)) + by))); } if (e.key === "Escape") set(null); },
    tabIndex: 0,
  };
}
