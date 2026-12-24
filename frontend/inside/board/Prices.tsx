"use client";
/** Five weeks of prices. The yard you choose is drawn in green; the others stay behind it in grey so you can still compare. */
import { useMemo, useState } from "react";
import { useI18n } from "@/lib/i18n";
import { ChartCard, scrub, steps, Tip, useSize } from "../charts/kit";
import c from "../charts/charts.module.css";
import { fill, rupee, shortDay } from "../words";
import { useYardPrices } from "./data";

export function Prices({ className }: { className?: string }) {
  const { d } = useI18n();
  const t = d.inside.today;
  const yards = useYardPrices();
  const [pick, setPick] = useState(yards[0]!.id);
  const [at, setAt] = useState<number | null>(null);
  const [ref, w, h] = useSize();
  const pad = { l: 52, r: 74, t: 14, b: 26 };
  const n = yards[0]!.days.length;
  const g = useMemo(() => {
    const all = yards.flatMap((y) => y.days.flatMap((p) => (p.price ? [p.price] : [])));
    const ys = steps(Math.min(...all) - 5, Math.max(...all) + 5, 3);
    const x = (i: number) => pad.l + (i / (n - 1)) * Math.max(1, w - pad.l - pad.r);
    const y = (v: number) => pad.t + (1 - (v - ys[0]!) / (ys.at(-1)! - ys[0]!)) * (h - pad.t - pad.b);
    const path = (days: { price: number | null }[]) => days.reduce((a, p, i) => (p.price ? `${a}${a ? "L" : "M"}${x(i).toFixed(1)} ${y(p.price).toFixed(1)}` : a), "");
    return { ys, x, y, path };
  }, [yards, w, h, n, pad.l, pad.r, pad.t, pad.b]);
  const mine = yards.find((y) => y.id === pick)!;
  const known = mine.days.flatMap((p, i) => (p.price ? [{ ...p, i }] : []));
  const last = known.at(-1)!;
  const change = last.price! - known[0]!.price!;
  const lastWith = (days: { price: number | null }[], i: number) => days[i]?.price ?? null;
  return (
    <ChartCard id="prices" className={className} title={t.prices} note={<strong>{fill(change >= 0 ? t.pricesUp : t.pricesDown, { yard: mine.name, price: rupee(last.price!), by: rupee(Math.abs(change)) })}</strong>}
      table={{ head: [t.colDay, ...yards.map((y) => y.name)], rows: yards[0]!.days.map((p, i) => [shortDay(p.day), ...yards.map((y) => (y.days[i]!.price ? rupee(y.days[i]!.price!) : t.closed))]).reverse() }}>
      <div className={c.chips} role="group" aria-label={t.yards}>{yards.map((y) => <button key={y.id} type="button" className={c.chip} aria-pressed={y.id === pick} onClick={() => setPick(y.id)}>{y.name}</button>)}</div>
      <div ref={ref} className={c.plot} role="img" aria-label={fill(t.pricesUp, { yard: mine.name, price: rupee(last.price!), by: rupee(Math.abs(change)) })} style={{ marginTop: ".9rem" }} {...scrub(n, Array.from({ length: n }, (_, i) => g.x(i)), at, setAt)}>
        {w > 0 && (
          <svg aria-hidden="true">
            {g.ys.map((v) => <g key={v}><line className={c.grid} x1={pad.l} x2={w - pad.r} y1={g.y(v)} y2={g.y(v)} /><text x={pad.l - 10} y={g.y(v) + 4} textAnchor="end">{new Intl.NumberFormat("en-IN").format(v)}</text></g>)}
            {(w > 560 ? [0, 7, 14, 21, 28, n - 1] : [0, 17, n - 1]).map((i) => <text key={i} x={g.x(i)} y={h - 4} textAnchor={i ? "middle" : "start"}>{shortDay(yards[0]!.days[i]!.day)}</text>)}
            <g className={c.wipe}>{yards.filter((y) => y.id !== pick).map((y) => <path key={y.id} d={g.path(y.days)} className={c.line} stroke="#c3cac7" strokeWidth={1.5} />)}<path key={pick} d={g.path(mine.days)} className={c.line} stroke="var(--green)" /></g>
            <circle cx={g.x(last.i)} cy={g.y(last.price!)} r={5} fill="var(--green)" stroke="#fff" strokeWidth={2} />
            <text data-strong x={g.x(last.i) + 12} y={g.y(last.price!) + 5}>{rupee(last.price!)}</text>
            {at !== null && <line className={c.cross} x1={g.x(at)} x2={g.x(at)} y1={pad.t} y2={h - pad.b} />}
            {at !== null && lastWith(mine.days, at) && <circle cx={g.x(at)} cy={g.y(mine.days[at]!.price!)} r={5} fill="var(--green)" stroke="#fff" strokeWidth={2} />}
          </svg>
        )}
        {at !== null && <Tip x={g.x(at)} y={8} width={w}><p>{shortDay(mine.days[at]!.day)}</p><dl>{[...yards].sort((a, b) => (b.days[at]!.price ?? 0) - (a.days[at]!.price ?? 0)).map((y) => <div key={y.id} style={{ display: "contents" }}><i style={{ "--tone": y.id === pick ? "var(--green)" : "#c3cac7" } as React.CSSProperties} /><dt>{y.name}</dt><dd>{y.days[at]!.price ? rupee(y.days[at]!.price!) : t.closed}</dd></div>)}</dl></Tip>}
      </div>
      <p className={c.foot}>{t.samplePrices}</p>
    </ChartCard>
  );
}
