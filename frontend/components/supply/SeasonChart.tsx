"use client";
/**
 * The year at the mandis: two charts on one month axis, each with its own single scale. Top: which months
 * the crop comes in (bars, past years as thin lines). Bottom: that month's price against the months
 * around it. Pointing at or focusing a month reads it out below; the same numbers are in the table.
 */
import { useState } from "react";
import { useI18n } from "@/lib/i18n";
import { seasonOrder } from "@/lib/supply/outlook";
import { fill } from "@/lib/supply/words";
import { SUPPLY_CROPS } from "@/lib/supply/crops";
import type { SupplyAnswer } from "@/lib/supply/types";

const W = 720, L = 56, R = 8, COL = (W - L - R) / 12;
const TOP = { t: 26, h: 170 }, LOW = { t: 26, h: 130 };
const signed = (x: number) => { const p = Math.round((x - 1) * 100); return `${p > 0 ? "+" : p < 0 ? "−" : ""}${Math.abs(p)}%`; };

export function SeasonChart({ answer }: { answer: SupplyAnswer }) {
  const { d } = useI18n();
  const t = d.supply, c = t.chart, r = answer.record;
  const [at, setAt] = useState<number | null>(null);
  if (!r) return <p className="meta">{c.noShare}</p>;
  const order = seasonOrder(r), share = r.share;
  const years = Object.entries(r.shareByYear).map(([y, s]) => [y, s] as const);
  const cap = Math.max(0.2, Math.ceil(Math.max(0, ...(share ?? []), ...years.flatMap(([, s]) => s)) * 10) / 10);
  const x = (i: number) => L + i * COL + COL / 2;
  const y = (v: number) => TOP.t + TOP.h - (v / cap) * TOP.h;
  const priced = r.priceByMonth.some(Boolean);
  const reach = Math.max(0.1, Math.ceil(Math.max(...r.priceByMonth.flatMap((p) => (p ? [Math.abs(p.low - 1), Math.abs(p.high - 1)] : [0]))) * 10) / 10);
  const py = (v: number) => LOW.t + LOW.h / 2 - ((v - 1) / reach) * (LOW.h / 2);
  const rush = r.rush ?? [];
  const read = (m: number) => {
    const p = r.priceByMonth[m], n = p ? Math.round((p.mid - 1) * 100) : 0;
    return `${share ? fill(c.readShare, { month: t.months[m]!, n: Math.round(share[m]! * 100) }) : `${t.months[m]}:`} ${p ? fill(n > 0 ? c.readUp : n < 0 ? c.readDown : c.readSame, { n: Math.abs(n) }) : ""}`;
  };
  const crop = SUPPLY_CROPS[answer.crop].name;
  const shown = at ?? answer.month;
  const marker = (h: number, top: number) => { const i = order.indexOf(answer.month); return <rect className="sup-you" x={L + i * COL + 1} y={top - 4} width={COL - 2} height={h + 8} rx={8} />; };
  const labels = (yy: number) => order.map((m, i) => <text key={m} className="sup-ax" data-you={m === answer.month || undefined} x={x(i)} y={yy} textAnchor="middle">{t.months[m]!.slice(0, 3)}</text>);
  const hits = (h: number) => order.map((m, i) => <rect key={m} x={L + i * COL} y={0} width={COL} height={h} fill="transparent" onPointerEnter={() => setAt(m)} onPointerDown={() => setAt(m)} />);
  return (
    <div className="sup-charts" onPointerLeave={() => setAt(null)}>
      <figure>
        <figcaption><b>{c.arrivals}</b><span>{share ? c.arrivalsNote : c.noShare}</span></figcaption>
        {share && <>
          <svg viewBox={`0 0 ${W} ${TOP.t + TOP.h + 26}`} role="img" aria-label={fill(c.label, { crop, list: order.map((m) => `${t.months[m]} ${Math.round(share[m]! * 100)}%`).join(", ") })}>
            {marker(TOP.h, TOP.t)}
            {[0, 0.5, 1].map((f) => <g key={f}><line className="sup-grid" x1={L} x2={W - R} y1={y(cap * f)} y2={y(cap * f)} /><text className="sup-ax" x={L - 8} y={y(cap * f) + 4} textAnchor="end">{Math.round(cap * f * 100)}%</text></g>)}
            {order.map((m, i) => { const h = Math.max(1, (share[m]! / cap) * TOP.h); return <rect key={m} className="sup-bar" data-rush={rush.includes(m) || undefined} data-at={at === m || undefined} x={x(i) - 15} y={TOP.t + TOP.h - h} width={30} height={h} rx={Math.min(4, h / 2)} />; })}
            {years.map(([yr, s]) => <polyline key={yr} className="sup-past" points={order.map((m, i) => `${x(i)},${y(s[m]!)}`).join(" ")} />)}
            <text className="sup-ax" data-you x={x(order.indexOf(answer.month))} y={14} textAnchor={order.indexOf(answer.month) === 0 ? "start" : order.indexOf(answer.month) === 11 ? "end" : "middle"}>{c.you}</text>
            {labels(TOP.t + TOP.h + 20)}{hits(TOP.t + TOP.h + 26)}
          </svg>
          <p className="sup-key"><span><i data-k={rush.length ? "rush" : "other"} />{rush.length ? c.rush : c.other}</span>{rush.length > 0 && <span><i data-k="other" />{c.other}</span>}<span><i data-k="past" />{c.past}</span></p>
        </>}
      </figure>
      {priced && <figure>
        <figcaption><b>{c.price}</b><span>{c.priceNote}</span></figcaption>
        <svg viewBox={`0 0 ${W} ${LOW.t + LOW.h + 26}`} role="img" aria-label={fill(c.label, { crop, list: order.map((m) => `${t.months[m]} ${r.priceByMonth[m] ? signed(r.priceByMonth[m]!.mid) : c.noPrice}`).join(", ") })}>
          {marker(LOW.h, LOW.t)}
          {[1 + reach, 1, 1 - reach].map((v) => <g key={v}><line className="sup-grid" data-zero={v === 1 || undefined} x1={L} x2={W - R} y1={py(v)} y2={py(v)} /><text className="sup-ax" x={L - 8} y={py(v) + 4} textAnchor="end">{signed(v)}</text></g>)}
          {order.map((m, i) => { const p = r.priceByMonth[m]; return p && <g key={m}><line className="sup-span" x1={x(i)} x2={x(i)} y1={py(p.high)} y2={py(p.low)} /><circle className="sup-dot" data-at={at === m || undefined} cx={x(i)} cy={py(p.mid)} r={6} /></g>; })}
          {labels(LOW.t + LOW.h + 20)}{hits(LOW.t + LOW.h + 26)}
        </svg>
      </figure>}
      <p className="sup-read" aria-hidden>{read(shown)}</p>
      <details className="sup-table"><summary>{c.table}</summary>
        <div className="ct-table"><table className="table">
          <thead><tr><th scope="col">{c.month}</th><th scope="col" className="r">{c.share}</th><th scope="col" className="r">{c.change}</th><th scope="col" className="r">{c.range}</th></tr></thead>
          <tbody>{order.map((m) => { const p = r.priceByMonth[m]; return <tr key={m}><th scope="row">{t.months[m]}</th><td className="r num">{share ? `${Math.round(share[m]! * 100)}%` : c.noPrice}</td><td className="r num">{p ? signed(p.mid) : c.noPrice}</td><td className="r num">{p ? `${signed(p.low)} to ${signed(p.high)}` : c.noPrice}</td></tr>; })}</tbody>
        </table></div>
      </details>
    </div>
  );
}
