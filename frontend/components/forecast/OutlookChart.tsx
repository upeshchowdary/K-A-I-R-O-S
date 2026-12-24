"use client";
/** Reported prices of the last weeks, joined to the likely range on the four days that were tested. */
import { useEffect, useRef, useState, type PointerEvent } from "react";
import { inTens, type Outlook } from "@/lib/forecast/types";
import { formatMoney, formatShort, type Paise } from "@/lib/format";
import { fmt, useI18n } from "@/lib/i18n";

const DAY = 86_400_000, H = 260, T = 14, B = 30, L = 8;
/** reports further apart than this are not joined by a line: nothing was reported in between */
const GAP_DAYS = 7;
const at = (iso: string) => Date.parse(`${iso}T00:00:00Z`) / DAY;

function steps(lo: number, hi: number): number[] {
  const raw = (hi - lo || hi * 0.1 || 1) / 3, mag = 10 ** Math.floor(Math.log10(raw));
  const step = [1, 2, 2.5, 5, 10].map((m) => m * mag).find((s) => s >= raw)!;
  const out: number[] = [];
  for (let v = Math.ceil(lo / step) * step; v <= hi; v += step) out.push(Math.round(v));
  return out;
}

export function OutlookChart({ outlook }: { outlook: Outlook }) {
  const { d, locale } = useI18n();
  const box = useRef<HTMLDivElement>(null);
  const [W, setW] = useState(720);
  const [near, setNear] = useState<number | null>(null);
  useEffect(() => {
    const el = box.current;
    if (!el) return;
    const see = new ResizeObserver(([e]) => setW(Math.max(260, Math.round(e!.contentRect.width))));
    see.observe(el);
    return () => see.disconnect();
  }, []);

  const last = outlook.last!, points = outlook.points.map((p) => ({ ...p, ...inTens(p) }));
  const history = outlook.history.slice(W < 520 ? -45 : 0);
  const values = [...history.map((p) => p.modal), ...points.flatMap((p) => [p.low, p.high])];
  const min = Math.min(...values), max = Math.max(...values), pad = Math.max((max - min) * 0.1, max * 0.01);
  const R = 74, d0 = at(history[0]!.date), d1 = at(points.at(-1)!.date);
  const x = (iso: string) => L + ((at(iso) - d0) / Math.max(1, d1 - d0)) * (W - L - R);
  const y = (v: number) => T + (1 - (v - min + pad) / (max - min + 2 * pad)) * (H - T - B);
  const money = (v: number) => formatMoney(Math.round(v / 100) * 100 as Paise, locale);

  const runs: (typeof history)[] = [];
  for (const p of history) {
    const run = runs.at(-1);
    if (run && at(p.date) - at(run.at(-1)!.date) <= GAP_DAYS) run.push(p); else runs.push([p]);
  }
  const start = `${x(last.date)},${y(last.modal)}`;
  const fan = [start, ...points.map((p) => `${x(p.date)},${y(p.high)}`), ...[...points].reverse().map((p) => `${x(p.date)},${y(p.low)}`)].join(" ");
  const end = points.at(-1)!;
  const spots = [...history.map((p) => ({ date: p.date, text: fmt(d.outlook.spotReported, { price: money(p.modal) }), v: p.modal })),
    ...points.map((p) => ({ date: p.date, text: fmt(d.outlook.range, { low: money(p.low), high: money(p.high) }), v: p.mid }))];
  const spot = near === null ? null : spots[near];
  const seek = (e: PointerEvent<SVGSVGElement>) => {
    const px = e.clientX - e.currentTarget.getBoundingClientRect().left;
    let best = 0;
    spots.forEach((s, i) => { if (Math.abs(x(s.date) - px) < Math.abs(x(spots[best]!.date) - px)) best = i; });
    setNear(best);
  };
  const months = Array.from({ length: 5 }, (_, i) => new Date(Date.UTC(new Date(d0 * DAY).getUTCFullYear(), new Date(d0 * DAY).getUTCMonth() + i, 1)).toISOString().slice(0, 10))
    .filter((m) => at(m) >= d0 && at(m) <= d1 && x(m) < W - R - 34 && x(m) > 14);
  // the two end labels must not sit on each other when the range is narrow
  const apart = Math.max(0, 16 - (y(end.low) - y(end.high))) / 2;

  return (
    <div ref={box} className="ol-chart">
      <p className="ol-spot num" aria-hidden>{spot ? <><b>{formatShort(spot.date, locale)}</b> {spot.text}</> : <span>{d.outlook.spotHint}</span>}</p>
      <svg width={W} height={H} viewBox={`0 0 ${W} ${H}`} role="presentation" onPointerMove={seek} onPointerDown={seek} onPointerLeave={() => setNear(null)}>
        {steps(min - pad, max + pad).map((v) => <line key={v} x1={L} x2={W - R} y1={y(v)} y2={y(v)} className="ol-grid" />)}
        {months.map((m) => <text key={m} x={x(m)} y={H - 8} textAnchor="middle" className="ol-ax">{formatShort(m, locale)}</text>)}
        <polygon points={fan} className="ol-fan" />
        <polyline points={[start, ...points.map((p) => `${x(p.date)},${y(p.mid)}`)].join(" ")} className="ol-mid" />
        {runs.map((run) => <polyline key={run[0]!.date} points={run.map((p) => `${x(p.date)},${y(p.modal)}`).join(" ")} className="ol-line" />)}
        {history.map((p) => <circle key={p.date} cx={x(p.date)} cy={y(p.modal)} r={1.8} className="ol-dot" />)}
        <circle cx={x(last.date)} cy={y(last.modal)} r={4.5} className="ol-last" />
        <text x={x(end.date) + 8} y={y(end.high) - apart} dominantBaseline="middle" className="ol-end">{money(end.high)}</text>
        <text x={x(end.date) + 8} y={y(end.low) + apart} dominantBaseline="middle" className="ol-end">{money(end.low)}</text>
        {steps(min - pad, max + pad).map((v) => <text key={v} x={0} y={y(v) - 5} className="ol-ax">{money(v)}</text>)}
        {spot && <g pointerEvents="none"><line x1={x(spot.date)} x2={x(spot.date)} y1={T} y2={H - B} className="ol-at" /><circle cx={x(spot.date)} cy={y(spot.v)} r={4} className="ol-last" /></g>}
      </svg>
      <p className="ol-legend"><span><i data-k="line" />{d.outlook.legendReported}</span><span><i data-k="fan" />{d.outlook.legendRange}</span></p>
    </div>
  );
}
