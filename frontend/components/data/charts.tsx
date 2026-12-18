"use client";
/**
 * Lightweight SVG charts with interactive crosshair tooltips.
 * Stable axes, labelled units, paired with accessible data table via <ChartTable>.
 */
import { useId, useState, type ReactNode } from "react";
import { useI18n } from "@/lib/i18n";
import { formatMoney, formatShort, formatNumber, type Paise } from "@/lib/format";

function niceTicks(min: number, max: number, count = 4): number[] {
  const span = max - min || 1;
  const step0 = span / count;
  const mag = 10 ** Math.floor(Math.log10(step0));
  const step = [1, 2, 2.5, 5, 10].map((m) => m * mag).find((s) => span / s <= count) ?? step0;
  const start = Math.floor(min / step) * step;
  const out: number[] = [];
  for (let v = start; v <= max + step * 0.001; v += step) out.push(Math.round(v * 1e6) / 1e6);
  return out;
}

/** Chart ⇄ table toggle wrapper. */
export function ChartTable({ chart, table, summary, title }: { chart: ReactNode; table: ReactNode; summary: string; title: string }) {
  const { d } = useI18n();
  const [view, setView] = useState<"chart" | "table">("chart");
  return (
    <figure className="ct">
      <div className="ct-head">
        <figcaption className="label">{title}</figcaption>
        <div role="group" aria-label={title} className="ct-toggle">
          <button type="button" className="chip" aria-pressed={view === "chart"} onClick={() => setView("chart")}>{d.common.chart}</button>
          <button type="button" className="chip" aria-pressed={view === "table"} onClick={() => setView("table")}>{d.common.table}</button>
        </div>
      </div>
      <p className="sr-only">{summary}</p>
      {view === "chart" ? <div aria-hidden>{chart}</div> : <div className="ct-table">{table}</div>}
    </figure>
  );
}

/* ------------------------------------------------------------------ time series with interactive scrub crosshair */
export interface TSPoint { date: string; min?: number; mid?: number; max?: number; status?: "reported" | "closed" | "not-reported" }
export interface TSForecast { date: string; p10: number; p50: number; p90: number }

export function TimeSeriesChart({ obs, fc, height = 260, unit, money = true, showRange = true }: {
  obs: TSPoint[]; fc?: TSForecast[]; height?: number; unit: string; money?: boolean; showRange?: boolean;
}) {
  const { locale, d } = useI18n();
  const id = useId();
  const [hoverIdx, setHoverIdx] = useState<number | null>(null);
  const W = 720, H = height, L = 68, R = 18, T = 34, B = 34;
  const all = [...obs.map((o) => o.date), ...(fc ?? []).map((f) => f.date)];
  const xs = (i: number) => L + (i / Math.max(1, all.length - 1)) * (W - L - R);
  const vals = [...obs.flatMap((o) => [o.min, o.max, o.mid]), ...(fc ?? []).flatMap((f) => [f.p10, f.p90])].filter((v): v is number => v !== undefined);
  const lo = Math.min(...vals), hi = Math.max(...vals);
  const ticks = niceTicks(lo - (hi - lo) * 0.08, hi + (hi - lo) * 0.08);
  const y0 = Math.min(ticks[0]!, lo), y1 = Math.max(ticks.at(-1)!, hi);
  const ys = (v: number) => T + (1 - (v - y0) / (y1 - y0)) * (H - T - B);
  const fmtV = (v: number) => (money ? formatMoney(Math.round(v) as Paise, locale) : formatNumber(v, locale));

  const segs: { i: number; p: TSPoint }[][] = [];
  let cur: { i: number; p: TSPoint }[] = [];
  obs.forEach((p, i) => { if (p.mid !== undefined) cur.push({ i, p }); else if (cur.length) { segs.push(cur); cur = []; } });
  if (cur.length) segs.push(cur);
  const cutX = xs(obs.length - 1);
  const fcStart = obs.length;
  const fcIdx = (k: number) => fcStart + k;
  const labelEvery = Math.ceil(all.length / 7);

  const hoverPoint = hoverIdx !== null
    ? (hoverIdx < obs.length
      ? { date: obs[hoverIdx]!.date, val: obs[hoverIdx]!.mid, kind: obs[hoverIdx]!.status ?? "reported" }
      : { date: fc?.[hoverIdx - obs.length]?.date ?? "", val: fc?.[hoverIdx - obs.length]?.p50, kind: "forecast" })
    : null;

  return (
    <div style={{ position: "relative" }}>
      <svg
        viewBox={`0 0 ${W} ${H}`}
        className="chart"
        role="presentation"
        onMouseLeave={() => setHoverIdx(null)}
        onMouseMove={(e) => {
          const rect = e.currentTarget.getBoundingClientRect();
          const sx = ((e.clientX - rect.left) / rect.width) * W;
          const idx = Math.round(((sx - L) / Math.max(1, W - L - R)) * (all.length - 1));
          setHoverIdx(Math.max(0, Math.min(all.length - 1, idx)));
        }}
      >
        <defs>
          <pattern id={`${id}-fc`} width="6" height="6" patternUnits="userSpaceOnUse" patternTransform="rotate(45)"><rect width="6" height="6" fill="var(--viz-band)" /><line x1="0" y1="0" x2="0" y2="6" stroke="var(--viz-forecast)" strokeOpacity={0.4} strokeWidth="1.5" /></pattern>
        </defs>
        {ticks.map((t) => (
          <g key={t}><line x1={L} x2={W - R} y1={ys(t)} y2={ys(t)} stroke="var(--viz-grid)" /><text x={L - 8} y={ys(t)} textAnchor="end" dominantBaseline="middle" className="ax">{fmtV(t)}</text></g>
        ))}
        {all.map((dt, i) => i % labelEvery === 0 && <text key={`${dt}-${i}`} x={xs(i)} y={H - 12} textAnchor="middle" className="ax">{formatShort(dt, locale)}</text>)}
        {showRange && segs.map((s, k) => (
          <polygon key={`b${k}`} fill="var(--viz-actual)" fillOpacity={0.16} points={[...s.map(({ i, p }) => `${xs(i)},${ys(p.max!)}`), ...[...s].reverse().map(({ i, p }) => `${xs(i)},${ys(p.min!)}`)].join(" ")} />
        ))}
        {segs.map((s, k) => <polyline key={`l${k}`} fill="none" stroke="var(--viz-actual)" strokeWidth={2.5} strokeLinejoin="round" points={s.map(({ i, p }) => `${xs(i)},${ys(p.mid!)}`).join(" ")} />)}
        {obs.map((p, i) => p.status === "closed" ? <g key={`c${i}`}><line x1={xs(i)} x2={xs(i)} y1={T} y2={H - B} stroke="var(--border-strong)" strokeDasharray="2 3" /></g>
          : p.status === "not-reported" ? <circle key={`n${i}`} cx={xs(i)} cy={H - B - 6} r={3} fill="none" stroke="var(--nodata-ink)" /> : null)}
        {fc && fc.length > 0 && (
          <g>
            <line x1={cutX} x2={cutX} y1={T} y2={H - B} stroke="var(--ink-muted)" strokeDasharray="4 4" />
            <text x={cutX + 6} y={T + 10} className="ax" style={{ fontWeight: 500 }}>{d.status.forecast} →</text>
            <polygon fill={`url(#${id}-fc)`} points={[...fc.map((f, k) => `${xs(fcIdx(k))},${ys(f.p90)}`), ...[...fc].reverse().map((f, k) => `${xs(fcIdx(fc.length - 1 - k))},${ys(f.p10)}`)].join(" ")} />
            <polyline fill="none" stroke="var(--viz-forecast)" strokeWidth={2} strokeDasharray="6 4" points={fc.map((f, k) => `${xs(fcIdx(k))},${ys(f.p50)}`).join(" ")} />
          </g>
        )}
        {hoverIdx !== null && (
          <g pointerEvents="none">
            <line x1={xs(hoverIdx)} x2={xs(hoverIdx)} y1={T} y2={H - B} stroke="var(--brand-800)" strokeOpacity={0.35} strokeWidth={1.5} />
            {hoverPoint?.val !== undefined && (
              <circle cx={xs(hoverIdx)} cy={ys(hoverPoint.val)} r={5.5} fill="var(--chart-dot, #fff)" stroke={hoverPoint.kind === "forecast" ? "var(--viz-forecast)" : "var(--brand-800)"} strokeWidth={3} />
            )}
          </g>
        )}
        <text x={L - 60} y={12} className="ax" style={{ fontWeight: 500 }}>{unit}</text>
      </svg>
      {hoverPoint && (
        <div className="ct-tip" aria-hidden>
          <span className="mono">{formatShort(hoverPoint.date, locale)}</span>
          <strong>{hoverPoint.val !== undefined ? fmtV(hoverPoint.val) : hoverPoint.kind}</strong>
        </div>
      )}
    </div>
  );
}

/* ------------------------------------------------------------------ cash balance: a step on a true time axis */
export interface CashPoint { date: string; bal: number; flow?: number; label?: string }
/** A balance only moves on dated events, so it is drawn as steps against real dates (not evenly spaced
 *  points joined by slopes). Green above zero, red below; each move is marked in for money in, out for money out. */
export function CashBalanceChart({ points, height = 280 }: { points: CashPoint[]; height?: number }) {
  const { locale } = useI18n();
  const id = useId().replace(/:/g, "");
  const [hover, setHover] = useState<number | null>(null);
  if (points.length === 0) return null;
  const W = 720, H = height, L = 68, R = 18, T = 20, B = 34;
  const ms = (dt: string) => Date.parse(`${dt}T00:00:00Z`);
  const t0 = ms(points[0]!.date), tLast = Math.max(ms(points.at(-1)!.date), t0 + 864e5);
  const tEnd = tLast + (tLast - t0) * 0.06;
  const xs = (t: number) => L + ((t - t0) / (tEnd - t0)) * (W - L - R);
  const bals = points.map((p) => p.bal);
  const lo = Math.min(0, ...bals), hi = Math.max(0, ...bals);
  const ticks = niceTicks(lo - (hi - lo) * 0.06, hi + (hi - lo) * 0.08);
  const y0 = Math.min(ticks[0]!, lo), y1 = Math.max(ticks.at(-1)!, hi);
  const ys = (v: number) => T + (1 - (v - y0) / (y1 - y0)) * (H - T - B);
  const fmtV = (v: number) => formatMoney(Math.round(v) as Paise, locale);
  const px = points.map((p) => xs(ms(p.date)));
  const line = points.map((p, i) => (i === 0 ? `M${px[0]!.toFixed(1)},${ys(p.bal).toFixed(1)}` : `H${px[i]!.toFixed(1)}V${ys(p.bal).toFixed(1)}`)).join("") + `H${W - R}`;
  const zy = ys(0);
  const area = `${line}V${zy.toFixed(1)}H${px[0]!.toFixed(1)}Z`;
  // x labels on the first of each month inside the range
  const months: number[] = [];
  const s0 = new Date(t0);
  for (let m = Date.UTC(s0.getUTCFullYear(), s0.getUTCMonth() + (s0.getUTCDate() === 1 ? 0 : 1), 1); m <= tEnd;
    m = Date.UTC(new Date(m).getUTCFullYear(), new Date(m).getUTCMonth() + 1, 1)) months.push(m);
  const h = hover !== null ? points[hover]! : null;
  return (
    <div className="cbc" style={{ position: "relative" }}>
      <svg viewBox={`0 0 ${W} ${H}`} className="chart" role="presentation"
        onMouseLeave={() => setHover(null)}
        onMouseMove={(e) => {
          const r = e.currentTarget.getBoundingClientRect();
          const x = ((e.clientX - r.left) / r.width) * W;
          let k = 0; for (let i = 0; i < px.length; i++) if (px[i]! <= x + 6) k = i;
          setHover(k);
        }}>
        <defs>
          <clipPath id={`${id}-up`}><rect x={0} y={0} width={W} height={Math.max(0, zy)} /></clipPath>
          <clipPath id={`${id}-dn`}><rect x={0} y={zy} width={W} height={Math.max(0, H - zy)} /></clipPath>
        </defs>
        {ticks.map((t) => (
          <g key={t}><line x1={L} x2={W - R} y1={ys(t)} y2={ys(t)} stroke="var(--viz-grid)" /><text x={L - 8} y={ys(t)} textAnchor="end" dominantBaseline="middle" className="ax">{fmtV(t)}</text></g>
        ))}
        {months.map((m) => <text key={m} x={xs(m)} y={H - 12} textAnchor="middle" className="ax">{formatShort(new Date(m).toISOString().slice(0, 10), locale)}</text>)}
        <path d={area} fill="var(--paddy-wash)" clipPath={`url(#${id}-up)`} />
        <path d={area} fill="var(--kumkum-wash)" clipPath={`url(#${id}-dn)`} />
        <line x1={L} x2={W - R} y1={zy} y2={zy} stroke="var(--ink-soft)" strokeDasharray="3 4" />
        <path d={line} fill="none" stroke="var(--paddy-deep)" strokeWidth={2.25} strokeLinejoin="round" clipPath={`url(#${id}-up)`} className="cbc-line" />
        <path d={line} fill="none" stroke="var(--kumkum)" strokeWidth={2.25} strokeLinejoin="round" clipPath={`url(#${id}-dn)`} className="cbc-line" />
        {points.map((p, i) => i > 0 && (
          <circle key={i} cx={px[i]} cy={ys(p.bal)} r={hover === i ? 6 : 4.25} fill="#fff" strokeWidth={2.25}
            stroke={(p.flow ?? 0) >= 0 ? "var(--paddy)" : "var(--kumkum)"} style={{ transition: "r 160ms" }} />
        ))}
        {h && hover !== null && <line x1={px[hover]} x2={px[hover]} y1={T} y2={H - B} stroke="var(--ink)" strokeOpacity={0.18} pointerEvents="none" />}
      </svg>
      {h && (
        <div className="ct-tip cbc-tip" aria-hidden>
          <span>{formatShort(h.date, locale)}{h.label ? ` · ${h.label}` : ""}</span>
          {h.flow !== undefined && <span className="num" data-dir={h.flow >= 0 ? "in" : "out"}>{h.flow >= 0 ? "+" : "−"}{fmtV(Math.abs(h.flow))}</span>}
          <strong className="num">{fmtV(h.bal)}</strong>
        </div>
      )}
    </div>
  );
}

/* ------------------------------------------------------------------ horizontal interval (P10/P50/P90) */
export interface Interval { label: string; p10: number; p50: number; p90: number; blocked?: boolean; tag?: string }
export function IntervalChart({ rows, money = true, unit }: { rows: Interval[]; money?: boolean; unit?: string }) {
  const { locale } = useI18n();
  const W = 720, rowH = 62, L = 210, R = 24, T = 34;
  const H = T + rows.length * rowH + 30;
  const lo = Math.min(...rows.map((r) => r.p10)), hi = Math.max(...rows.map((r) => r.p90));
  const ticks = niceTicks(lo - (hi - lo) * 0.1, hi + (hi - lo) * 0.1, 5);
  const x0 = Math.min(ticks[0]!, lo), x1 = Math.max(ticks.at(-1)!, hi);
  const xs = (v: number) => L + ((v - x0) / (x1 - x0)) * (W - L - R);
  const f = (v: number) => (money ? formatMoney(Math.round(v) as Paise, locale) : formatNumber(v, locale));
  return (
    <svg viewBox={`0 0 ${W} ${H}`} className="chart" role="presentation">
      {ticks.map((t) => <g key={t}><line x1={xs(t)} x2={xs(t)} y1={T - 6} y2={H - 26} stroke="var(--viz-grid)" /><text x={xs(t)} y={H - 8} textAnchor="middle" className="ax">{f(t)}</text></g>)}
      {unit && <text x={W - R} y={12} textAnchor="end" className="ax">{unit}</text>}
      {rows.map((r, i) => {
        const y = T + i * rowH + rowH / 2;
        // feasible plans in brand green, blocked ones in stone; the likely value is named above its dot
        const c = r.blocked ? "var(--ink-soft)" : "var(--paddy-deep)", band = r.blocked ? "var(--stone-100)" : "var(--paddy-wash)";
        return (
          <g key={r.label} className="iv-row">
            <text x={0} y={y - 6} className="ax ax-v" style={{ fontSize: 13 }}>{r.label}</text>
            {r.tag && <text x={0} y={y + 12} className="ax">{r.tag}</text>}
            <rect x={xs(r.p10)} y={y - 9} width={Math.max(2, xs(r.p90) - xs(r.p10))} height={18} rx={9} fill={band} stroke={c} strokeOpacity={0.35} />
            <circle cx={xs(r.p50)} cy={y} r={6} fill="#fff" stroke={c} strokeWidth={3} />
            <text x={xs(r.p50)} y={y - 15} textAnchor="middle" className="ax ax-v" style={{ fontSize: 12 }}>{f(r.p50)}</text>
          </g>
        );
      })}
    </svg>
  );
}

/* ------------------------------------------------------------------ waterfall with hover emphasis */
export interface WStep { label: string; value: number; kind: "start" | "add" | "sub" | "total" }
export function Waterfall({ steps, height = 300 }: { steps: WStep[]; height?: number }) {
  const { locale } = useI18n();
  const [activeBar, setActiveBar] = useState<number | null>(null);
  const W = 720, H = height, L = 70, R = 12, T = 22, B = 56;
  const bars: { s: WStep; from: number; to: number }[] = [];
  for (const s of steps) {
    const prev = bars.length ? bars[bars.length - 1]!.to : 0;
    if (s.kind === "start" || s.kind === "total") bars.push({ s, from: 0, to: s.value });
    else bars.push({ s, from: prev, to: s.kind === "add" ? prev + s.value : prev - s.value });
  }
  const maxV = Math.max(...bars.flatMap((b) => [b.from, b.to]));
  const minV = Math.min(0, ...bars.flatMap((b) => [b.from, b.to]));
  const ticks = niceTicks(minV, maxV * 1.06, 4);
  const yv = (v: number) => T + (1 - (v - ticks[0]!) / (ticks.at(-1)! - ticks[0]!)) * (H - T - B);
  const bw = (W - L - R) / steps.length;
  return (
    <svg viewBox={`0 0 ${W} ${H}`} className="chart" role="presentation" onMouseLeave={() => setActiveBar(null)}>
      {ticks.map((t) => <g key={t}><line x1={L} x2={W - R} y1={yv(t)} y2={yv(t)} stroke="var(--viz-grid)" /><text x={L - 8} y={yv(t)} textAnchor="end" dominantBaseline="middle" className="ax">{formatMoney(Math.round(t) as Paise, locale)}</text></g>)}
      {bars.map(({ s, from, to }, i) => {
        const x = L + i * bw + bw * 0.16, w = bw * 0.68;
        const top = yv(Math.max(from, to)), h = Math.max(2, Math.abs(yv(from) - yv(to)));
        const fill = s.kind === "sub" ? "var(--viz-cost, #b85a3a)" : s.kind === "total" ? "var(--brand-800)" : s.kind === "start" ? "var(--brand-700)" : "var(--leaf-500)";
        const hi = activeBar === i;
        return (
          <g key={s.label} onMouseEnter={() => setActiveBar(i)} style={{ cursor: "default" }}>
            <rect x={x} y={top} width={w} height={h} rx={5} fill={fill} opacity={activeBar === null || hi ? 1 : 0.68} />
            <text x={x + w / 2} y={top - 6} textAnchor="middle" className="ax ax-v">{s.kind === "sub" ? "−" : ""}{formatMoney(Math.round(s.value) as Paise, locale)}</text>
            <text x={x + w / 2} y={H - B + 18} textAnchor="middle" className="ax">{s.label.length > 13 ? s.label.slice(0, 12) + "…" : s.label}</text>
            {i < bars.length - 1 && <line x1={x + w} x2={x + bw} y1={yv(to)} y2={yv(to)} stroke="var(--border-strong)" strokeDasharray="2 2" />}
          </g>
        );
      })}
    </svg>
  );
}

/* ------------------------------------------------------------------ sparkline (index series) */
export function Sparkline({ values, height = 56, width = 220, label }: { values: (number | null)[]; height?: number; width?: number; label: string }) {
  const v = values.filter((x): x is number => x !== null);
  if (v.length < 2) return null;
  const lo = Math.min(...v), hi = Math.max(...v);
  const pts = values.map((x, i) => (x === null ? null : `${(i / (values.length - 1)) * (width - 8) + 4},${height - 6 - ((x - lo) / (hi - lo || 1)) * (height - 12)}`)).filter(Boolean);
  return (
    <svg viewBox={`0 0 ${width} ${height}`} width={width} height={height} role="img" aria-label={label}>
      <polyline fill="none" stroke="var(--brand-700)" strokeWidth={2.2} points={pts.join(" ")} />
      {pts.map((p, i) => { const [x, y] = p!.split(","); return <circle key={i} cx={x} cy={y} r={3} fill="var(--brand-800)" />; })}
    </svg>
  );
}
