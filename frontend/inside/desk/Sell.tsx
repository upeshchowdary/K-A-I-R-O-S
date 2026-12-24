"use client";
/** Every way to sell the standing crop, in one table: what is kept after costs decides, not the price. A row opens its sum. */
import { ArrowRight } from "lucide-react";
import Link from "next/link";
import { useState } from "react";
import { useI18n } from "@/lib/i18n";
import { fill, rupee, shortDay } from "../words";
import { useWays, type Way } from "./data";
import { TONE } from "./look";
import { WayTile } from "./icons";
import { Badge, Drawer, Legend, Lined, Panel, Row, slide, useSort } from "./parts";
import s from "./desk.module.css";

const LINE = 4000; // rupees in one line of the table's bars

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
      <div className={`${s.scroll} ${s.wideOnly}`}><table className={s.table}><thead><tr>{th("way", t.way)}{th("price", t.price, true)}{th("cost", t.costs, true)}{th("keep", t.keep, true)}<th className={s.wide} aria-hidden="true" /><th scope="col" data-n="">{t.than}</th>{th("when", t.when, true)}</tr></thead>
        <tbody>{sorted.map((w, i) => { const first = w.id === best.id; return (
          <Row key={w.id} {...slide} data-press="" data-best={first || undefined} onClick={() => setOpen(w)}>
            <th scope="row"><span className={s.who}><WayTile id={w.id} best={first} /><button type="button">{t.ways[w.id]}</button>{first && <Badge tone="good">{t.best}</Badge>}</span></th><td data-n="">{rupee(w.price)}</td><td data-n="">{rupee(w.cost)}</td><td data-n=""><strong>{rupee(w.kept)}</strong></td>
            <td className={s.wide}><Lined n={top / LINE} size="s" fills={[{ from: 0, to: w.kept / LINE, tone: first ? TONE.profit : "#7fb79b" }, { from: w.kept / LINE, to: w.gross / LINE, tone: TONE.spent }]} /></td>
            <td data-n="" className={first ? undefined : s.down}>{first ? "–" : rupee(w.kept - best.kept)}</td><td data-n="">{shortDay(w.day)}</td>
          </Row>); })}</tbody></table></div>
      <ul className={`${s.list} ${s.phoneOnly}`}>{ways.map((w, i) => <li key={w.id} data-best={i === 0 || undefined}><button type="button" onClick={() => setOpen(w)}><WayTile id={w.id} best={i === 0} /><span><strong>{t.ways[w.id]}</strong><small>{fill(t.offer, { day: shortDay(w.day), price: rupee(w.price) })}</small></span><span><strong>{rupee(w.kept)}</strong><small>{i === 0 ? <Badge tone="good">{t.best}</Badge> : <em>{rupee(w.kept - best.kept)}</em>}</small></span></button></li>)}</ul>
      <div className={`${s.pad} ${s.wideOnly}`}><Legend items={[{ name: t.keep, tone: TONE.profit, kind: "box" }, { name: t.costs, tone: TONE.spent, kind: "box" }]}>{fill(t.unit, { n: rupee(LINE) })}</Legend></div>
      {open && (
        <Drawer title={t.ways[open.id]!} note={fill(t.sale, { day: shortDay(open.day) })} close={() => setOpen(null)}>
          <dl className={s.sum}>
            <div><dt>{fill(t.sum, { q: open.quintal, price: rupee(open.price) })}</dt><dd>{rupee(open.gross)}</dd></div>
            {open.parts.map((p) => <div key={p.id}><dt>{t.parts[p.id]}</dt><dd>{rupee(-p.value)}</dd></div>)}
            <div data-total=""><dt>{t.keep}</dt><dd>{rupee(open.kept)}</dd></div>
          </dl>
          <Lined n={open.gross / 1000} size="l" fills={[{ from: 0, to: open.kept / 1000, tone: TONE.profit }, { from: open.kept / 1000, to: open.gross / 1000, tone: TONE.spent }]} />
          <ul className={s.facts}><li>{t.basis[open.basis]}</li>{open.loss > 0 && <li>{fill(t.loss, { n: open.loss })}</li>}</ul>
          <Link href="/app/markets" className={s.go}>{t.open}<ArrowRight size={16} /></Link>
        </Drawer>
      )}
    </Panel>
  );
}
