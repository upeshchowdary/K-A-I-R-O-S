"use client";
/** The parts of a business page: panels, tabs, badges, counted lines, charts that read out under the finger, a season to drag through, tables that sort, and a drawer that is a sheet on the phone. */
import { ArrowDown, ArrowUp, ChartNoAxesColumn, Table2, X } from "lucide-react";
import { motion } from "motion/react";
import { useCallback, useEffect, useId, useMemo, useRef, useState, type CSSProperties, type ReactNode } from "react";
import { useI18n } from "@/lib/i18n";
import { scrub, steps, Tip, useSize } from "../charts/kit";
import { shortDay } from "../words";
import { DAY, isoDay } from "./look";
import s from "./desk.module.css";

/** True from the first time the thing is on the screen: its drawing waits until someone can see it. */
export function useSeen() {
  const [seen, setSeen] = useState(false);
  const watch = useRef<IntersectionObserver | null>(null);
  const ref = useCallback((el: HTMLElement | null) => {
    watch.current?.disconnect();
    if (!el) return;
    watch.current = new IntersectionObserver(([e]) => { if (e!.isIntersecting) { setSeen(true); watch.current?.disconnect(); } }, { rootMargin: "0px 0px -12% 0px" });
    watch.current.observe(el);
  }, []);
  return [ref, seen] as const;
}

export function Panel({ id, title, note, tools, table, children, className, flush }: { id: string; title: string; note?: ReactNode; tools?: ReactNode; table?: { head: string[]; rows: ReactNode[][] }; children: ReactNode; className?: string; flush?: boolean }) {
  const { d } = useI18n();
  const t = d.inside.today;
  const [grid, setGrid] = useState(false);
  const [ref, seen] = useSeen();
  return (
    <section ref={ref} className={`${s.panel} ${className ?? ""}`} aria-labelledby={id} data-flush={flush || undefined} data-seen={seen || undefined}>
      <header className={s.head}><h2 id={id}>{title}</h2>{note && <p>{note}</p>}{(tools || table) && <div className={s.tools}>{tools}{table && <button type="button" className={s.icon} aria-pressed={grid} aria-label={grid ? t.asChart : t.asTable} title={grid ? t.asChart : t.asTable} onClick={() => setGrid(!grid)}>{grid ? <ChartNoAxesColumn size={17} /> : <Table2 size={17} />}</button>}</div>}</header>
      {grid && table ? <div className={s.scroll} tabIndex={0} role="region" aria-label={title}><table className={s.table}><thead><tr>{table.head.map((h, i) => <th key={h} scope="col" data-n={i ? "" : undefined}>{h}</th>)}</tr></thead><tbody>{table.rows.map((r, i) => <tr key={i}>{r.map((c, k) => (k ? <td key={k} data-n="">{c}</td> : <th key={k} scope="row">{c}</th>))}</tr>)}</tbody></table></div> : children}
    </section>
  );
}

export function Tabs<T extends string>({ name, items, on, set, onDark }: { name: string; items: { id: T; label: string }[]; on: T; set: (x: T) => void; onDark?: boolean }) {
  return <div className={s.tabs} data-dark={onDark || undefined} role="group" aria-label={name}>{items.map((x) => <button key={x.id} type="button" aria-pressed={x.id === on} onClick={() => set(x.id)}>{x.id === on && <motion.i layoutId={`tabs-${name}`} transition={{ type: "spring", stiffness: 520, damping: 40 }} />}<span>{x.label}</span></button>)}</div>;
}
export const Badge = ({ tone, children }: { tone: "good" | "warn" | "bad" | "info" | "plain"; children: ReactNode }) => <span className={s.badge} data-tone={tone}>{children}</span>;
export const Legend = ({ items, children }: { items: { name: string; tone: string; kind?: "dash" | "box" | "soft" }[]; children?: ReactNode }) => <ul className={s.legend}>{items.map((x) => <li key={x.name}><i data-kind={x.kind} style={{ "--tone": x.tone } as CSSProperties} />{x.name}</li>)}{children && <li className={s.unit}>{children}</li>}</ul>;

/** Counted lines, like rows in a field: `n` lines in all, and what fills them from where to where. Every line is worth the same. */
export function Lined({ n, fills, size = "m" }: { n: number; fills: { from: number; to: number; tone: string }[]; size?: "s" | "m" | "l" }) {
  return <span className={s.lined} data-size={size} style={{ "--n": Math.max(1, Math.round(n)) } as CSSProperties} aria-hidden="true">{fills.map((f, i) => <i key={i} style={{ left: `${(f.from / n) * 100}%`, width: `${(Math.max(0, f.to - f.from) / n) * 100}%`, background: f.tone, "--i": i } as CSSProperties} />)}</span>;
}

/** A trend with no axis: only its shape matters, the figure beside it is the value. */
export function Spark({ values, tone = "var(--brand)", w = 84, h = 30, stairs }: { values: number[]; tone?: string; w?: number; h?: number; stairs?: boolean }) {
  if (values.length < 2) return null;
  const lo = Math.min(...values), hi = Math.max(...values);
  const pts = values.map((v, i) => ({ x: 2 + (i / (values.length - 1)) * (w - 6), y: 3 + (1 - (v - lo) / (hi - lo || 1)) * (h - 6) }));
  const line = draw(pts, stairs ? 2 : null);
  return <svg className={s.spark} width={w} height={h} aria-hidden="true" style={{ color: tone }}><path d={`${line}V${h}H${pts[0]!.x}Z`} fill="currentColor" opacity=".12" /><path d={line} fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinejoin="round" strokeLinecap="round" /><circle cx={pts.at(-1)!.x} cy={pts.at(-1)!.y} r="2.500" fill="currentColor" /></svg>;
}

export interface Series { id: string; tone: string; points: { x: number; y: number | null }[]; stairs?: boolean; dash?: boolean; area?: boolean; under?: string }
export type Place = { x: (v: number) => number; y: (v: number) => number; h: number; left: number };
/** A line through the points. `round` makes it a stair with softened corners: money stays where it is until the day it moves. */
function draw(p: { x: number; y: number }[], round: number | null) {
  if (!p.length) return "";
  const f = (v: number) => v.toFixed(1);
  let out = `M${f(p[0]!.x)} ${f(p[0]!.y)}`;
  for (let i = 1; i < p.length; i += 1) {
    const a = p[i - 1]!, b = p[i]!;
    if (round === null) { out += `L${f(b.x)} ${f(b.y)}`; continue; }
    const dy = b.y - a.y, way = Math.sign(dy), half = Math.abs(dy) / 2;
    if (half < 0.3) { out += `H${f(b.x)}`; continue; }
    const r1 = Math.min(round, (b.x - a.x) / 2, half), r2 = Math.min(round, i + 1 < p.length ? (p[i + 1]!.x - b.x) / 2 : 0, half);
    out += `H${f(b.x - r1)}Q${f(b.x)} ${f(a.y)} ${f(b.x)} ${f(a.y + way * r1)}V${f(b.y - way * r2)}Q${f(b.x)} ${f(b.y)} ${f(b.x + r2)} ${f(b.y)}`;
  }
  return out;
}

/** Lines on one axis between two moments. `marks` are the places the pointer can stop at; `foot` keeps room under the dates for rows of their own; `bare` drops the money axis, for the phone's opening card. */
export function Lines({ label, series, from, to, ticks, format, marks, tip, onAt, height = 240, right = 14, foot = 0, extra, zero, bare }: { label: string; series: Series[]; from: number; to: number; ticks: { at: number; text: string }[]; format: (v: number) => string; marks: number[]; tip?: (i: number) => ReactNode; onAt?: (i: number | null) => void; height?: number; right?: number; foot?: number; extra?: (p: Place) => ReactNode; zero?: boolean; bare?: boolean }) {
  const [ref, w, h] = useSize();
  const [at, setAtIn] = useState<number | null>(null);
  const setAt = (i: number | null) => { if (i !== at) { setAtIn(i); onAt?.(i); } };
  const id = useId();
  const g = useMemo(() => {
    const seen = series.flatMap((q) => { const inside = q.points.filter((p) => p.y !== null && p.x >= from && p.x <= to).map((p) => p.y!); const before = q.points.findLast((p) => p.y !== null && p.x < from); return before && q.points.some((p) => p.x >= from) ? [...inside, before.y!] : inside; });
    const all = seen.length ? seen : [0, 1];
    const lo = zero ? Math.min(0, ...all) : Math.min(...all), hi = zero ? Math.max(0, ...all) : Math.max(...all);
    const ys = bare ? [lo, hi === lo ? lo + 1 : hi] : steps(lo, hi === lo ? lo + 1 : hi, 4);
    const left = bare ? 2 : Math.max(46, 14 + Math.max(...ys.map((v) => format(v).length)) * 7.2);
    const x = (v: number) => left + ((v - from) / (to - from || 1)) * Math.max(1, w - left - right);
    const y = (v: number) => 12 + (1 - (v - ys[0]!) / (ys.at(-1)! - ys[0]! || 1)) * Math.max(1, h - 40 - foot);
    // dates that would run into each other give way; the first and the last stay
    const wide = (k: { text: string }) => k.text.length * 7 + 12;
    const fits: typeof ticks = [];
    ticks.forEach((k, i) => { const p = fits.at(-1); const end = ticks.at(-1)!; if (i === ticks.length - 1 || !p || (x(k.at) - x(p.at) >= (i === 1 ? wide(p) + wide(k) / 2 : wide(k)) && x(end.at) - x(k.at) >= wide(end) + wide(k) / 2)) fits.push(k); });
    return { ys, left, x, y, fits };
  }, [series, from, to, w, h, right, format, zero, foot, ticks, bare]);
  const on = at !== null && at < marks.length ? at : null;
  const feel = scrub(marks.length, marks.map(g.x), on, setAt);
  const base = g.y(zero ? 0 : g.ys[0]!);
  return (
    <div ref={ref} className={s.plot} data-bare={bare || undefined} style={{ minHeight: height }} role="img" aria-label={label} {...feel} onPointerDown={feel.onPointerMove} onPointerCancel={() => setAt(null)}>
      {w > 0 && (
        <svg aria-hidden="true">
          <defs>
            <clipPath id={id}><rect x={g.left - 6} y="0" width={Math.max(0, w - g.left - right + 12)} height={h} /></clipPath>
            <clipPath id={`${id}a`}><rect x={g.left} y="0" width={Math.max(0, w - g.left - right)} height={Math.max(0, base)} /></clipPath>
            <clipPath id={`${id}b`}><rect x={g.left} y={base} width={Math.max(0, w - g.left - right)} height={h} /></clipPath>
            {series.filter((q) => q.area).map((q, i) => <g key={q.id}><linearGradient id={`${id}u${i}`} gradientUnits="userSpaceOnUse" x1="0" x2="0" y1="8" y2={base}><stop offset="0" stopColor={q.tone} stopOpacity={bare ? 0.5 : 0.28} /><stop offset="1" stopColor={q.tone} stopOpacity={bare ? 0.04 : 0.03} /></linearGradient><linearGradient id={`${id}d${i}`} gradientUnits="userSpaceOnUse" x1="0" x2="0" y1={base} y2={h - 26 - foot}><stop offset="0" stopColor={q.under ?? q.tone} stopOpacity=".04" /><stop offset="1" stopColor={q.under ?? q.tone} stopOpacity=".24" /></linearGradient></g>)}
          </defs>
          {!bare && g.ys.map((v) => <g key={v}><line x1={g.left} x2={w - right} y1={g.y(v)} y2={g.y(v)} className={v === 0 && zero ? s.zero : s.rule} /><text x={g.left - 9} y={g.y(v) + 4} textAnchor="end">{format(v)}</text></g>)}
          {bare && zero && <line x1={0} x2={w} y1={base} y2={base} className={s.zero} />}
          {g.fits.map((k) => <text key={k.at} x={g.x(k.at)} y={h - 5 - foot} textAnchor={g.x(k.at) < g.left + 14 ? "start" : g.x(k.at) > w - right - 18 ? "end" : "middle"}>{k.text}</text>)}
          <g className={s.wipe} key={series.map((q) => q.id).join()}>
            {series.map((q) => {
              const pts = q.points.filter((p): p is { x: number; y: number } => p.y !== null).map((p) => ({ x: g.x(p.x), y: g.y(p.y) }));
              if (!pts.length) return null;
              const p = draw(pts, q.stairs ? 3 : null), shape = `${p}V${base}H${pts[0]!.x}Z`, i = series.filter((k) => k.area).indexOf(q);
              return <g key={q.id}>{q.area && pts.length > 1 && <><g clipPath={`url(#${id}a)`}><path d={shape} fill={`url(#${id}u${i})`} /></g>{zero && <g clipPath={`url(#${id}b)`}><path d={shape} fill={`url(#${id}d${i})`} /></g>}</>}<g clipPath={`url(#${id})`}><path d={p} fill="none" stroke={q.tone} strokeWidth={bare ? 2.5 : 2.25} strokeDasharray={q.dash ? "1 6" : undefined} strokeLinejoin="round" strokeLinecap="round" /></g></g>;
            })}
          </g>
          {extra && <g className={s.late}>{extra({ x: g.x, y: g.y, h, left: g.left })}</g>}
          {on !== null && <line x1={g.x(marks[on]!)} x2={g.x(marks[on]!)} y1="4" y2={foot ? h - 2 : h - 26} className={s.cross} />}
          {on !== null && series.map((q) => { const p = q.points.find((k) => k.x === marks[on]); return p?.y != null && <circle key={q.id} cx={g.x(p.x)} cy={g.y(p.y)} r={bare ? 6 : 4.5} fill={q.tone} stroke={bare ? "var(--deep)" : "#fff"} strokeWidth={bare ? 3 : 2} />; })}
        </svg>
      )}
      {tip && on !== null && <Tip x={g.x(marks[on]!)} y={6} width={w}>{tip(on)}</Tip>}
    </div>
  );
}

export interface Event { x: number; amount: number; tone: string; plan: boolean }
/** Every day of the season as one thin line, taller and coloured where money moved. Drag, stretch or step the window; two clicks show the whole season. */
export function Season({ names, events, from, to, view, set }: { names: { box: string; from: string; to: string }; events: Event[]; from: number; to: number; view: [number, number]; set: (v: [number, number]) => void }) {
  const [ref, w, h] = useSize();
  const grab = useRef<{ what: "a" | "b" | "all"; at: number; view: [number, number] } | null>(null);
  const x = (v: number) => 1 + ((v - from) / (to - from || 1)) * (w - 2);
  const days = Math.round((to - from) / DAY);
  const each = w / days >= 2.6 ? 1 : 2;
  const top = Math.max(1, ...events.map((e) => e.amount));
  const least = 14 * DAY;
  const fit = (a: number, b: number): [number, number] => [Math.max(from, Math.min(a, to - least)), Math.min(to, Math.max(b, from + least))];
  const shift = (what: "a" | "b" | "all", v: [number, number], by: number) => {
    if (what === "a") return set(fit(Math.min(v[0] + by, v[1] - least), v[1]));
    if (what === "b") return set(fit(v[0], Math.max(v[1] + by, v[0] + least)));
    const move = Math.max(from - v[0], Math.min(to - v[1], by));
    set([v[0] + move, v[1] + move]);
  };
  const key = (what: "a" | "b") => (e: React.KeyboardEvent) => { const by = e.key === "ArrowRight" ? 7 : e.key === "ArrowLeft" ? -7 : 0; if (by) { e.preventDefault(); shift(what, view, by * DAY); } };
  const inside = (v: number) => v >= view[0] - DAY / 2 && v <= view[1] + DAY / 2;
  return (
    <div ref={ref} className={s.season} role="group" aria-label={names.box} onDoubleClick={() => set([from, to])}
      onPointerDown={(e) => { const px = e.clientX - e.currentTarget.getBoundingClientRect().left; const near = e.pointerType === "touch" ? 24 : 12; const a = Math.abs(px - x(view[0])), b = Math.abs(px - x(view[1])); grab.current = { what: Math.min(a, b) < near ? (a < b ? "a" : "b") : "all", at: px, view }; e.currentTarget.setPointerCapture(e.pointerId); }}
      onPointerMove={(e) => { const k = grab.current; if (!k || !w) return; shift(k.what, k.view, ((e.clientX - e.currentTarget.getBoundingClientRect().left - k.at) / w) * (to - from)); }}
      onPointerUp={() => { grab.current = null; }} onPointerCancel={() => { grab.current = null; }}>
      <span className={s.window} style={{ left: x(view[0]), width: Math.max(0, x(view[1]) - x(view[0])) }} />
      {w > 0 && <svg aria-hidden="true">
        {Array.from({ length: Math.floor(days / each) + 1 }, (_, i) => from + i * each * DAY).map((v) => <line key={v} x1={x(v)} x2={x(v)} y1={h - 9} y2={h - 15} className={s.day} data-in={inside(v) || undefined} />)}
        {[...events].sort((a, b) => b.amount - a.amount).map((e, i) => <line key={i} x1={x(e.x)} x2={x(e.x)} y1={h - 9} y2={h - 17 - (h - 30) * Math.sqrt(e.amount / top)} stroke={e.tone} strokeWidth="2.500" strokeLinecap="round" opacity={(inside(e.x) ? 1 : 0.28) * (e.plan ? 0.45 : 1)} />)}
      </svg>}
      {(["a", "b"] as const).map((k, i) => <button key={k} type="button" role="slider" aria-label={i ? names.to : names.from} aria-valuemin={from} aria-valuemax={to} aria-valuenow={view[i]!} aria-valuetext={shortDay(isoDay(view[i]!))} style={{ left: x(view[i]!) }} data-side={k} onKeyDown={key(k)} />)}
    </div>
  );
}

type Key<T> = (r: T) => number | string | null;
/** Press a column's name to sort by it, press again to turn it round. What is missing stays last. */
export function useSort<T>(rows: T[], keys: Record<string, Key<T>>, first: { by: string; down: boolean }) {
  const [sort, setSort] = useState(first);
  const key = keys[sort.by]!;
  const sorted = [...rows].sort((a, b) => { const x = key(a), y = key(b); if (x === null || y === null) return x === y ? 0 : x === null ? 1 : -1; const c = typeof x === "number" && typeof y === "number" ? x - y : String(x).localeCompare(String(y)); return sort.down ? -c : c; });
  const th = (id: string, label: string, n?: boolean) => <th key={id} scope="col" data-n={n ? "" : undefined} aria-sort={sort.by === id ? (sort.down ? "descending" : "ascending") : "none"}><button type="button" className={s.sort} onClick={() => setSort((o) => (o.by === id ? { by: id, down: !o.down } : { by: id, down: !!n }))}>{label}{sort.by === id && !sort.down ? <ArrowUp size={13} strokeWidth={2.4} /> : <ArrowDown size={13} strokeWidth={2.4} />}</button></th>;
  return { sorted, th };
}
export const Row = motion.tr;
export const slide = { layout: "position", transition: { type: "spring", stiffness: 420, damping: 38 } } as const;

/** The detail behind a row: a drawer from the side, on the phone a sheet from below that can be pulled down. Escape, the button or a press outside closes it and puts the focus back. */
export function Drawer({ title, note, close, children, low }: { title: string; note?: ReactNode; close: () => void; children: ReactNode; low?: boolean }) {
  const { d } = useI18n();
  const box = useRef<HTMLDialogElement>(null);
  const pull = useRef<{ y: number; at: number; t: number; speed: number } | null>(null);
  const [out, setOut] = useState(false);
  const [by, setBy] = useState<number | null>(null);
  useEffect(() => { const el = box.current!; if (!el.open) el.showModal(); }, []);
  const shut = () => { setBy(null); setOut(true); setTimeout(() => box.current?.close(), 220); };
  return (
    <dialog ref={box} className={s.drawer} data-out={out || undefined} data-low={low || undefined} data-held={by !== null || undefined} style={by ? { translate: `0 ${by}px` } : undefined} aria-label={title} onClose={close} onCancel={(e) => { e.preventDefault(); shut(); }} onClick={(e) => (e.target === e.currentTarget || (e.defaultPrevented && (e.target as Element).closest("a[href]"))) && shut() /* a page chosen in the sheet is not opened underneath it */}>
      <div>
        <header onPointerDown={(e) => { if (innerWidth > 700 || (e.target as HTMLElement).closest("button")) return; pull.current = { y: e.clientY, at: e.clientY, t: e.timeStamp, speed: 0 }; e.currentTarget.setPointerCapture(e.pointerId); }} onPointerMove={(e) => { const p = pull.current; if (!p) return; const dt = e.timeStamp - p.t; if (dt > 0) p.speed = p.speed * 0.4 + ((e.clientY - p.at) / dt) * 0.6; p.at = e.clientY; p.t = e.timeStamp; setBy(Math.max(0, e.clientY - p.y)); }} onPointerUp={(e) => { const p = pull.current; pull.current = null; if (!p) return; /* far enough, or a short quick flick */ if ((by ?? 0) > 80 || ((by ?? 0) > 12 && p.speed > 0.5 && e.timeStamp - p.t < 80)) shut(); else setBy(null); }} onPointerCancel={() => { pull.current = null; setBy(null); }}>
          <div><h2>{title}</h2>{note && <p>{note}</p>}</div><button type="button" className={s.icon} aria-label={d.inside.desk.shut} onClick={shut}><X size={19} /></button>
        </header>
        {children}
      </div>
    </dialog>
  );
}
