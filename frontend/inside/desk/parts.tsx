"use client";
/** The parts of a business page: a panel with a title and its answer, tabs, badges, small trends, charts that read out under the pointer, a window to drag over time, tables that sort, and a drawer for the detail. */
import { ArrowDown, ArrowUp, ChartNoAxesColumn, Table2, X } from "lucide-react";
import { motion } from "motion/react";
import { useEffect, useId, useMemo, useRef, useState, type CSSProperties, type ReactNode } from "react";
import { useI18n } from "@/lib/i18n";
import { scrub, steps, Tip, useSize } from "../charts/kit";
import { shortDay } from "../words";
import s from "./desk.module.css";

export function Panel({ id, title, note, tools, table, children, className, flush }: { id: string; title: string; note?: ReactNode; tools?: ReactNode; table?: { head: string[]; rows: ReactNode[][] }; children: ReactNode; className?: string; flush?: boolean }) {
  const { d } = useI18n();
  const t = d.inside.today;
  const [grid, setGrid] = useState(false);
  return (
    <section className={`${s.panel} ${className ?? ""}`} aria-labelledby={id} data-flush={flush || undefined}>
      <header className={s.head}><div><h2 id={id}>{title}</h2>{note && <p>{note}</p>}</div>{(tools || table) && <div className={s.tools}>{tools}{table && <button type="button" className={s.icon} aria-pressed={grid} aria-label={grid ? t.asChart : t.asTable} title={grid ? t.asChart : t.asTable} onClick={() => setGrid(!grid)}>{grid ? <ChartNoAxesColumn size={17} /> : <Table2 size={17} />}</button>}</div>}</header>
      {grid && table ? <div className={s.scroll} tabIndex={0} role="region" aria-label={title}><table className={s.table}><thead><tr>{table.head.map((h, i) => <th key={h} scope="col" data-n={i ? "" : undefined}>{h}</th>)}</tr></thead><tbody>{table.rows.map((r, i) => <tr key={i}>{r.map((c, k) => (k ? <td key={k} data-n="">{c}</td> : <th key={k} scope="row">{c}</th>))}</tr>)}</tbody></table></div> : children}
    </section>
  );
}

export function Tabs<T extends string>({ name, items, on, set }: { name: string; items: { id: T; label: string }[]; on: T; set: (x: T) => void }) {
  return <div className={s.tabs} role="group" aria-label={name}>{items.map((x) => <button key={x.id} type="button" aria-pressed={x.id === on} onClick={() => set(x.id)}>{x.id === on && <motion.i layoutId={`tabs-${name}`} transition={{ type: "spring", stiffness: 520, damping: 40 }} />}<span>{x.label}</span></button>)}</div>;
}
export const Badge = ({ tone, children }: { tone: "good" | "warn" | "bad" | "info" | "plain"; children: ReactNode }) => <span className={s.badge} data-tone={tone}>{children}</span>;
export const Legend = ({ items }: { items: { name: string; tone: string; kind?: "dash" | "box" | "soft" | "dot" }[] }) => <ul className={s.legend}>{items.map((x) => <li key={x.name}><i data-kind={x.kind} style={{ "--tone": x.tone } as CSSProperties} />{x.name}</li>)}</ul>;

/** A trend with no axis: only its shape matters, the figure beside it is the value. */
export function Spark({ values, tone = "var(--brand)", w = 84, h = 30, stairs }: { values: number[]; tone?: string; w?: number; h?: number; stairs?: boolean }) {
  if (values.length < 2) return null;
  const lo = Math.min(...values), hi = Math.max(...values);
  const x = (i: number) => 2 + (i / (values.length - 1)) * (w - 6);
  const y = (v: number) => 3 + (1 - (v - lo) / (hi - lo || 1)) * (h - 6);
  const line = values.reduce((a, v, i) => (i ? `${a}${stairs ? `H${x(i).toFixed(1)}V${y(v).toFixed(1)}` : `L${x(i).toFixed(1)} ${y(v).toFixed(1)}`}` : `M${x(0)} ${y(v).toFixed(1)}`), "");
  return <svg className={s.spark} width={w} height={h} aria-hidden="true"><path d={`${line}V${h}H${x(0)}Z`} fill={tone} opacity=".1" /><path d={line} fill="none" stroke={tone} strokeWidth="1.75" strokeLinejoin="round" strokeLinecap="round" /><circle cx={x(values.length - 1)} cy={y(values.at(-1)!)} r="2.500" fill={tone} /></svg>;
}

export interface Series { id: string; tone: string; points: { x: number; y: number | null }[]; stairs?: boolean; dash?: boolean; area?: boolean; under?: string }
export type Place = { x: (v: number) => number; y: (v: number) => number; h: number; left: number };
const stepPath = (pts: Series["points"], x: (v: number) => number, y: (v: number) => number, stairs?: boolean) => pts.reduce((a, p) => (p.y === null ? a : !a ? `M${x(p.x).toFixed(1)} ${y(p.y).toFixed(1)}` : stairs ? `${a}H${x(p.x).toFixed(1)}V${y(p.y).toFixed(1)}` : `${a}L${x(p.x).toFixed(1)} ${y(p.y).toFixed(1)}`), "");

/** Lines on one axis between two moments. `marks` are the places the pointer can stop at; `foot` keeps room under the dates for rows of their own. */
export function Lines({ label, series, from, to, ticks, format, marks, tip, height = 240, right = 14, foot = 0, extra, zero }: { label: string; series: Series[]; from: number; to: number; ticks: { at: number; text: string }[]; format: (v: number) => string; marks: number[]; tip: (i: number) => ReactNode; height?: number; right?: number; foot?: number; extra?: (p: Place) => ReactNode; zero?: boolean }) {
  const [ref, w, h] = useSize();
  const [at, setAt] = useState<number | null>(null);
  const clip = useId();
  const g = useMemo(() => {
    const seen = series.flatMap((q) => { const inside = q.points.filter((p) => p.y !== null && p.x >= from && p.x <= to).map((p) => p.y!); const before = q.points.findLast((p) => p.y !== null && p.x < from); return before && q.points.some((p) => p.x >= from) ? [...inside, before.y!] : inside; });
    const all = seen.length ? seen : [0, 1];
    const ys = steps(zero ? Math.min(0, ...all) : Math.min(...all), zero ? Math.max(0, ...all) : Math.max(...all), 4);
    const left = Math.max(46, 14 + Math.max(...ys.map((v) => format(v).length)) * 7.2);
    const x = (v: number) => left + ((v - from) / (to - from || 1)) * Math.max(1, w - left - right);
    const y = (v: number) => 12 + (1 - (v - ys[0]!) / (ys.at(-1)! - ys[0]! || 1)) * Math.max(1, h - 40 - foot);
    // dates that would run into each other give way; the first and the last stay
    const wide = (k: { text: string }) => k.text.length * 7 + 12;
    const fits: typeof ticks = [];
    ticks.forEach((k, i) => { const p = fits.at(-1); const end = ticks.at(-1)!; if (i === ticks.length - 1 || !p || (x(k.at) - x(p.at) >= (i === 1 ? wide(p) + wide(k) / 2 : wide(k)) && x(end.at) - x(k.at) >= wide(end) + wide(k) / 2)) fits.push(k); });
    return { ys, left, x, y, fits };
  }, [series, from, to, w, h, right, format, zero, foot, ticks]);
  const on = at !== null && at < marks.length ? at : null;
  return (
    <div ref={ref} className={s.plot} style={{ minHeight: height }} role="img" aria-label={label} {...scrub(marks.length, marks.map(g.x), on, setAt)}>
      {w > 0 && (
        <svg aria-hidden="true">
          <clipPath id={clip}><rect x={g.left - 6} y="0" width={Math.max(0, w - g.left - right + 12)} height={h} /></clipPath>
          <clipPath id={`${clip}a`}><rect x={g.left} y="0" width={Math.max(0, w - g.left - right)} height={Math.max(0, g.y(0))} /></clipPath>
          <clipPath id={`${clip}b`}><rect x={g.left} y={g.y(0)} width={Math.max(0, w - g.left - right)} height={h} /></clipPath>
          {g.ys.map((v) => <g key={v}><line x1={g.left} x2={w - right} y1={g.y(v)} y2={g.y(v)} className={v === 0 && zero ? s.zero : s.rule} /><text x={g.left - 9} y={g.y(v) + 4} textAnchor="end">{format(v)}</text></g>)}
          {g.fits.map((k) => <text key={k.at} x={g.x(k.at)} y={h - 5 - foot} textAnchor={g.x(k.at) < g.left + 14 ? "start" : g.x(k.at) > w - right - 18 ? "end" : "middle"}>{k.text}</text>)}
          <g className={s.wipe} key={series.map((q) => q.id).join()}>
            {series.map((q) => {
              const p = stepPath(q.points, g.x, g.y, q.stairs);
              const known = q.points.filter((k) => k.y !== null);
              const shape = known.length > 1 ? `${p}V${g.y(zero ? 0 : g.ys[0]!)}H${g.x(known[0]!.x)}Z` : "";
              return <g key={q.id}>{q.area && shape && (zero ? <><g clipPath={`url(#${clip}a)`}><path d={shape} fill={q.tone} opacity=".11" /></g><g clipPath={`url(#${clip}b)`}><path d={shape} fill={q.under ?? q.tone} opacity=".1" /></g></> : <g clipPath={`url(#${clip})`}><path d={shape} fill={q.tone} opacity=".1" /></g>)}<g clipPath={`url(#${clip})`}><path d={p} fill="none" stroke={q.tone} strokeWidth="2" strokeDasharray={q.dash ? "1 5" : undefined} strokeLinejoin="round" strokeLinecap="round" /></g></g>;
            })}
          </g>
          {extra && <g className={s.late}>{extra({ x: g.x, y: g.y, h, left: g.left })}</g>}
          {on !== null && <line x1={g.x(marks[on]!)} x2={g.x(marks[on]!)} y1="6" y2={foot ? h - 2 : h - 26} className={s.cross} />}
          {on !== null && series.map((q) => { const p = q.points.find((k) => k.x === marks[on]); return p?.y != null && <circle key={q.id} cx={g.x(p.x)} cy={g.y(p.y)} r="4.500" fill={q.tone} stroke="#fff" strokeWidth="2" />; })}
        </svg>
      )}
      {on !== null && <Tip x={g.x(marks[on]!)} y={6} width={w}>{tip(on)}</Tip>}
    </div>
  );
}

const DAY = 86_400_000;
/** The whole season, small, with a window to drag, stretch or move with the arrow keys. Two clicks show everything again. */
export function Brush({ names, points, tone, from, to, view, set }: { names: { box: string; from: string; to: string }; points: { x: number; y: number }[]; tone: string; from: number; to: number; view: [number, number]; set: (v: [number, number]) => void }) {
  const [ref, w, h] = useSize();
  const grab = useRef<{ what: "a" | "b" | "all"; at: number; view: [number, number] } | null>(null);
  const x = (v: number) => ((v - from) / (to - from || 1)) * w;
  const lo = Math.min(0, ...points.map((p) => p.y)), hi = Math.max(1, ...points.map((p) => p.y));
  const y = (v: number) => 5 + (1 - (v - lo) / (hi - lo)) * Math.max(1, h - 10);
  const least = 14 * DAY;
  const fit = (a: number, b: number): [number, number] => [Math.max(from, Math.min(a, to - least)), Math.min(to, Math.max(b, from + least))];
  const shift = (what: "a" | "b" | "all", v: [number, number], by: number) => {
    if (what === "a") return set(fit(Math.min(v[0] + by, v[1] - least), v[1]));
    if (what === "b") return set(fit(v[0], Math.max(v[1] + by, v[0] + least)));
    const move = Math.max(from - v[0], Math.min(to - v[1], by));
    set([v[0] + move, v[1] + move]);
  };
  const line = stepPath(points, x, y, true);
  const key = (what: "a" | "b") => (e: React.KeyboardEvent) => { const by = e.key === "ArrowRight" ? 7 : e.key === "ArrowLeft" ? -7 : 0; if (by) { e.preventDefault(); shift(what, view, by * DAY); } };
  const iso = (v: number) => shortDay(new Date(v + 5.5 * 3_600_000).toISOString());
  return (
    <div ref={ref} className={s.brush} role="group" aria-label={names.box} onDoubleClick={() => set([from, to])}
      onPointerDown={(e) => { const px = e.clientX - e.currentTarget.getBoundingClientRect().left; const near = e.pointerType === "touch" ? 24 : 12; const a = Math.abs(px - x(view[0])), b = Math.abs(px - x(view[1])); grab.current = { what: Math.min(a, b) < near ? (a < b ? "a" : "b") : "all", at: px, view }; e.currentTarget.setPointerCapture(e.pointerId); }}
      onPointerMove={(e) => { const k = grab.current; if (!k || !w) return; const px = e.clientX - e.currentTarget.getBoundingClientRect().left; shift(k.what, k.view, ((px - k.at) / w) * (to - from)); }}
      onPointerUp={() => { grab.current = null; }} onPointerCancel={() => { grab.current = null; }}>
      {w > 0 && <svg aria-hidden="true"><path d={`${line}V${y(0)}H${x(points[0]!.x)}Z`} fill={tone} opacity=".14" /><path d={line} fill="none" stroke={tone} strokeWidth="1.250" opacity=".75" /></svg>}
      <i style={{ left: 0, width: x(view[0]) }} /><i style={{ left: x(view[1]), right: 0 }} />
      <span className={s.window} style={{ left: x(view[0]), width: x(view[1]) - x(view[0]) }} />
      {(["a", "b"] as const).map((k, i) => <button key={k} type="button" role="slider" aria-label={i ? names.to : names.from} aria-valuemin={from} aria-valuemax={to} aria-valuenow={view[i]!} aria-valuetext={iso(view[i]!)} style={{ left: x(view[i]!) }} onKeyDown={key(k)} />)}
    </div>
  );
}

type Key<T> = (r: T) => number | string | null;
/** Press a column's name to sort by it, press again to turn it round. What is missing stays last. */
export function useSort<T>(rows: T[], keys: Record<string, Key<T>>, first: { by: string; down: boolean }) {
  const [sort, setSort] = useState(first);
  const key = keys[sort.by]!;
  const sorted = [...rows].sort((a, b) => { const x = key(a), y = key(b); if (x === null || y === null) return x === y ? 0 : x === null ? 1 : -1; const c = typeof x === "number" && typeof y === "number" ? x - y : String(x).localeCompare(String(y)); return sort.down ? -c : c; });
  const th = (id: string, label: string, n?: boolean, far?: boolean) => <th key={id} scope="col" className={far ? s.far : undefined} data-n={n ? "" : undefined} aria-sort={sort.by === id ? (sort.down ? "descending" : "ascending") : "none"}><button type="button" className={s.sort} onClick={() => setSort((o) => (o.by === id ? { by: id, down: !o.down } : { by: id, down: !!n }))}>{label}{sort.by === id && !sort.down ? <ArrowUp size={13} strokeWidth={2.4} /> : <ArrowDown size={13} strokeWidth={2.4} />}</button></th>;
  return { sorted, th };
}
export const Row = motion.tr;
export const slide = { layout: "position", transition: { type: "spring", stiffness: 420, damping: 38 } } as const;

/** The detail behind a row, from the side. Escape, the button or a press outside closes it and puts the focus back. */
export function Drawer({ title, note, close, children }: { title: string; note?: ReactNode; close: () => void; children: ReactNode }) {
  const { d } = useI18n();
  const box = useRef<HTMLDialogElement>(null);
  const [out, setOut] = useState(false);
  useEffect(() => { const el = box.current!; if (!el.open) el.showModal(); }, []);
  const shut = () => { setOut(true); setTimeout(() => box.current?.close(), 200); };
  return (
    <dialog ref={box} className={s.drawer} data-out={out || undefined} aria-label={title} onClose={close} onCancel={(e) => { e.preventDefault(); shut(); }} onClick={(e) => e.target === e.currentTarget && shut()}>
      <div><header><div><h2>{title}</h2>{note && <p>{note}</p>}</div><button type="button" className={s.icon} aria-label={d.inside.desk.shut} onClick={shut}><X size={19} /></button></header>{children}</div>
    </dialog>
  );
}
