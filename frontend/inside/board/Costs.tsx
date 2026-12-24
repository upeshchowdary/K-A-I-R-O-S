"use client";
/** Where the money went, largest first. */
import { useI18n } from "@/lib/i18n";
import { ChartCard } from "../charts/kit";
import c from "../charts/charts.module.css";
import { fill, rupee } from "../words";
import { useSeasonBoard } from "./data";

export function Costs({ className }: { className?: string }) {
  const { d } = useI18n();
  const t = d.inside.today;
  const { costs, spent, sold } = useSeasonBoard();
  const top = costs[0]!;
  return (
    <ChartCard id="costs" className={className} title={t.costs} note={<strong>{fill(t.costsNote, { part: t.parts[top.id]!, share: Math.round((top.amount / spent) * 100) })}</strong>} table={{ head: [t.colWhat, t.colCost, t.colShare], rows: costs.map((x) => [t.parts[x.id]!, rupee(x.amount), `${Math.round((x.amount / spent) * 100)}%`]) }}>
      <div className={c.rows}>
        {costs.map((x, i) => (
          <div key={x.id} className={c.row}>
            <span className={c.head}><span>{t.parts[x.id]}</span><span>{rupee(x.amount)}</span></span>
            <span className={c.track} aria-hidden="true" style={{ width: `${(x.amount / top.amount) * 100}%`, "--i": i } as React.CSSProperties}><i style={{ flex: 1, "--tone": i ? "#8a9491" : "var(--ink)" } as React.CSSProperties} /></span>
          </div>
        ))}
      </div>
      <p className={c.note} style={{ marginTop: "auto", paddingTop: "1rem" }}>{fill(t.costsOf, { share: Math.round((spent / sold) * 100) })}</p>
    </ChartCard>
  );
}
