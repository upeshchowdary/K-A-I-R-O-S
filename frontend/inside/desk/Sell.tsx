"use client";
/** Every way to sell the standing crop, in one table: what is kept after costs decides, not the price. A row opens its sum. */
import { ArrowRight } from "lucide-react";
import Link from "next/link";
import { useState } from "react";
import { useI18n } from "@/lib/i18n";
import { fill, rupee, shortDay } from "../words";
import { useWays, type Way } from "./data";
import { TONE } from "./look";
import { Badge, Drawer, Legend, Panel, Row, slide, useSort } from "./parts";
import s from "./desk.module.css";

export function Sell() {
  const { d } = useI18n();
  const t = d.inside.desk.sell;
  const ways = useWays();
  const [open, setOpen] = useState<Way | null>(null);
  const best = ways[0]!;
  const yard = ways.find((w) => w.id === "guntur") ?? ways.at(-1)!;
  const top = Math.max(...ways.map((w) => w.gross));
  const { sorted, th } = useSort(ways, { way: (w) => t.ways[w.id]!, price: (w) => w.price, cost: (w) => w.cost, keep: (w) => w.kept, when: (w) => w.day }, { by: "keep", down: true });
  return (
    <Panel id="sell" title={t.title} note={fill(t.lead, { more: rupee(best.kept - yard.kept), less: rupee(yard.price - best.price) })} className={s.w8} flush tools={<Badge tone="plain">{t.estimate}</Badge>}>
      <div className={s.scroll}><table className={s.table}><thead><tr>{th("way", t.way)}{th("price", t.price, true, true)}{th("cost", t.costs, true, true)}{th("keep", t.keep, true)}<th className={`${s.wide} ${s.far}`} aria-hidden="true" /><th scope="col" data-n="">{t.than}</th>{th("when", t.when, true, true)}</tr></thead>
        <tbody>{sorted.map((w, i) => { const first = w.id === best.id; return (
          <Row key={w.id} {...slide} data-press="" data-best={first || undefined} onClick={() => setOpen(w)}>
            <th scope="row"><button type="button">{t.ways[w.id]}</button>{first && <Badge tone="good">{t.best}</Badge>}</th><td data-n="" className={s.far}>{rupee(w.price)}</td><td data-n="" className={s.far}>{rupee(w.cost)}</td><td data-n=""><strong>{rupee(w.kept)}</strong></td>
            <td className={`${s.wide} ${s.far}`} aria-hidden="true"><span className={s.track}><i style={{ width: `${(w.kept / top) * 100}%`, background: first ? TONE.profit : TONE.soft, "--i": i } as React.CSSProperties} /><i style={{ width: `${(w.cost / top) * 100}%`, background: TONE.spent, "--i": i } as React.CSSProperties} /></span></td>
            <td data-n="" className={first ? undefined : s.down}>{first ? "–" : rupee(w.kept - best.kept)}</td><td data-n="" className={s.far}>{shortDay(w.day)}</td>
          </Row>); })}</tbody></table></div>
      <div className={s.pad}><Legend items={[{ name: t.keep, tone: TONE.profit, kind: "box" }, { name: t.costs, tone: TONE.spent, kind: "box" }]} /></div>
      {open && (
        <Drawer title={t.ways[open.id]!} note={fill(t.sale, { day: shortDay(open.day) })} close={() => setOpen(null)}>
          <dl className={s.sum}>
            <div><dt>{fill(t.sum, { q: open.quintal, price: rupee(open.price) })}</dt><dd>{rupee(open.gross)}</dd></div>
            {open.parts.map((p) => <div key={p.id}><dt>{t.parts[p.id]}</dt><dd>{rupee(-p.value)}</dd></div>)}
            <div data-total=""><dt>{t.keep}</dt><dd>{rupee(open.kept)}</dd></div>
          </dl>
          <span className={s.track} aria-hidden="true"><i style={{ width: `${(open.kept / open.gross) * 100}%`, background: TONE.profit }} /><i style={{ width: `${(open.cost / open.gross) * 100}%`, background: TONE.spent }} /></span>
          <ul className={s.facts}><li>{t.basis[open.basis]}</li>{open.loss > 0 && <li>{fill(t.loss, { n: open.loss })}</li>}</ul>
          <Link href="/app/markets" className={s.go}>{t.open}<ArrowRight size={16} /></Link>
        </Drawer>
      )}
    </Panel>
  );
}
