"use client";
/** Where to sell: what stays with the farmer, not what the yard shouts. The bar is the whole sale; the grey part never comes home. */
import { useState } from "react";
import { useI18n } from "@/lib/i18n";
import { ChartCard, Key } from "../charts/kit";
import c from "../charts/charts.module.css";
import { fill, rupee, shortDay } from "../words";
import { useWaysToSell } from "./data";

export function Sell({ className }: { className?: string }) {
  const { d } = useI18n();
  const t = d.inside.today;
  const ways = useWaysToSell();
  const [on, setOn] = useState<string | null>(null);
  const top = Math.max(...ways.map((w) => w.gross));
  const best = ways[0]!;
  const yard = ways.find((w) => w.id === "guntur") ?? ways.at(-1)!; // the yard everyone names first
  const name = (id: string) => t.ways[id] ?? id;
  return (
    <ChartCard id="sell" className={className} title={t.sell} note={<strong>{fill(best.price < yard.price ? t.sellTwist : t.sellBest, { best: name(best.id), less: rupee(yard.price - best.price), more: rupee(best.kept - yard.kept), yard: name(yard.id) })}</strong>}
      table={{ head: [t.colWay, t.colPrice, t.colCost, t.colKept], rows: ways.map((w) => [`${name(w.id)}, ${shortDay(w.day)}`, rupee(w.price), rupee(w.cost), rupee(w.kept)]) }}>
      <div className={c.rows} onPointerLeave={() => setOn(null)}>
        {ways.map((w, i) => (
          <button key={w.id} type="button" className={c.row} data-on={on === w.id || undefined} onPointerEnter={() => setOn(w.id)} onFocus={() => setOn(w.id)} onBlur={() => setOn(null)} onClick={() => setOn(w.id)}>
            <span className={c.head}><span>{name(w.id)}</span><span>{rupee(w.kept)}</span></span>
            <span className={c.track} aria-hidden="true" style={{ width: `${(w.gross / top) * 100}%`, "--i": i } as React.CSSProperties}><i style={{ flex: w.kept, "--tone": i === 0 ? "var(--green)" : "color-mix(in srgb, var(--green) 46%, #fff)" } as React.CSSProperties} /><i style={{ flex: w.cost, "--tone": "#8a9491" } as React.CSSProperties} /></span>
            <span className={c.head}><small>{fill(t.sellRow, { price: rupee(w.price), cost: rupee(w.cost) })}</small><small>{shortDay(w.day)}</small></span>
          </button>
        ))}
      </div>
      <div className={c.keys}><Key kind="bar" tone="var(--green)">{t.kept}</Key><Key kind="bar" tone="#8a9491">{t.costsWord}</Key></div>
    </ChartCard>
  );
}
