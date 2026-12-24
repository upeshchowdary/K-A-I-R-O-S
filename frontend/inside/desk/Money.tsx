"use client";
/** From sales to profit as a statement drawn in bars; the entries behind it; and what the shed is short of. */
import { AlertTriangle, ArrowRight } from "lucide-react";
import Link from "next/link";
import { useState } from "react";
import { useI18n } from "@/lib/i18n";
import { fill, rupee, shortDay } from "../words";
import { useStock, type Books } from "./data";
import { TONE } from "./look";
import { Badge, Panel, Row, slide, Tabs, useSort } from "./parts";
import s from "./desk.module.css";

export function Bridge({ b }: { b: Books }) {
  const { d } = useI18n();
  const t = d.inside.desk.costs;
  const [mode, setMode] = useState<"now" | "end">("now");
  const all = mode === "end";
  const sold = b.sold + (all ? b.planSold : 0);
  const parts = b.parts.map((p) => ({ id: p.id, value: p.spent + (all ? p.planned : 0) }));
  const spent = parts.reduce((a, p) => a + p.value, 0);
  const profit = sold - spent;
  const top = Math.max(sold, spent, 1);
  const low = Math.min(0, profit);
  const at = (v: number) => ((v - low) / (top - low)) * 100;
  const rows = [{ id: "sold", name: t.sold, value: sold, from: 0, to: sold, tone: TONE.sold as string }, ...parts.map((p, i) => { const before = sold - parts.slice(0, i).reduce((a, x) => a + x.value, 0); return { id: p.id, name: t.parts[p.id]!, value: -p.value, from: before - p.value, to: before, tone: TONE.spent as string }; }), { id: "profit", name: t.profit, value: profit, from: Math.min(0, profit), to: Math.max(0, profit), tone: profit < 0 ? TONE.loss : TONE.profit }];
  return (
    <Panel id="bridge" title={t.title} note={sold > 0 ? fill(t.lead, { n: Math.round((profit / sold) * 100) }) : t.none} className={s.w6} tools={<Tabs name={t.title} on={mode} set={setMode} items={(["now", "end"] as const).map((id) => ({ id, label: t.modes[id] }))} />}>
      <ul className={s.bridge}>{rows.map((r) => <li key={r.id} data-total={r.id === "sold" || r.id === "profit" || undefined}><span>{r.name}</span><span className={s.rail} aria-hidden="true"><i data-none={r.value === 0 || undefined} style={{ left: `${at(r.from)}%`, width: `${Math.max(0, at(r.to) - at(r.from))}%`, background: r.tone }} /></span><strong>{rupee(r.value)}</strong></li>)}</ul>
    </Panel>
  );
}

type Show = "all" | "sale" | "expense" | "unbilled";
export function Entries({ b }: { b: Books }) {
  const { d } = useI18n();
  const t = d.inside.desk.entries;
  const [show, setShow] = useState<Show>("all");
  const type = (e: Books["entries"][number]) => (e.kind === "sale" ? t.sale : d.inside.desk.costs.parts[e.category] ?? e.category);
  const { sorted, th } = useSort(b.entries.filter((e) => show === "all" || (show === "unbilled" ? !e.bill : e.kind === show)), { what: (e) => e.what, date: (e) => e.day, type, proof: (e) => (e.bill ? 1 : 0), amount: (e) => e.amount }, { by: "date", down: true });
  return (
    <Panel id="entries" title={t.title} note={fill(t.lead, { a: b.bills.have, b: b.bills.all })} className={s.w8} flush tools={<Tabs name={t.title} on={show} set={setShow} items={(["all", "sale", "expense", "unbilled"] as const).map((id) => ({ id, label: t.show[id] }))} />}>
      <div className={`${s.scroll} ${s.tall}`}><table className={s.table}><thead><tr>{th("what", t.what)}{th("date", t.date, false, true)}{th("type", t.type, false, true)}{th("proof", t.proof)}{th("amount", t.amount, true)}</tr></thead>
        <tbody>{sorted.map((e) => <Row key={e.id} {...slide}><th scope="row">{e.what}<small className={s.near}>{shortDay(e.day)}, {type(e).toLowerCase()}</small></th><td className={s.far}>{shortDay(e.day)}</td><td className={s.far}>{type(e)}</td><td>{e.bill ? <Badge tone="good">{t.bill}</Badge> : <Badge tone="warn">{t.told}</Badge>}</td><td data-n="" className={e.amount > 0 ? s.up : undefined}>{e.amount > 0 ? "+" : ""}{rupee(e.amount)}</td></Row>)}{!sorted.length && <tr><td colSpan={5}>{t.none}</td></tr>}</tbody></table></div>
      <p className={s.foot}><Link href="/app/money/ledger" className={s.more}>{t.all}<ArrowRight size={15} /></Link></p>
    </Panel>
  );
}

export function Stock() {
  const { d } = useI18n();
  const t = d.inside.desk.stock;
  const stock = useStock();
  const kg = (n: number) => (n < 1 ? `${Math.round(n * 1000)} g` : `${n} kg`);
  const out = stock.find((x) => x.short > 0);
  return (
    <Panel id="stock" title={t.title} note={out ? fill(t.lead, { name: t.names[out.id] ?? out.id }) : t.ok} className={s.w4}>
      <ul className={s.stock}>{stock.map((x, i) => (
        <li key={x.id}>
          <p><strong>{t.names[x.id]}</strong>{x.short > 0 ? <Badge tone="bad"><AlertTriangle size={12} />{kg(x.short)} {t.short.toLowerCase()}</Badge> : <Badge tone="good">{t.enough}</Badge>}</p>
          <span className={s.track} aria-hidden="true"><i style={{ width: `${(x.have / x.need) * 100}%`, background: TONE.profit, "--i": i } as React.CSSProperties} /><i style={{ width: `${(x.coming / x.need) * 100}%`, background: TONE.soft, "--i": i } as React.CSSProperties} /></span>
          <small>{kg(x.have)} {t.have.toLowerCase()}{x.coming ? `, ${kg(x.coming)} ${t.coming.toLowerCase()}` : ""}, {fill(t.need, { n: kg(x.need) }).replace(/^of /, "")}</small>
          {x.buy && <div className={s.buy}><span><strong>{fill(t.buy, { n: x.buy.n, pack: kg(x.buy.pack), total: rupee(x.buy.total) })}</strong><small>{fill(t.seller, { seller: x.buy.seller })}</small></span><Link href="/app/inputs/quotes" className={s.button}>{t.quotes}</Link></div>}
        </li>
      ))}</ul>
    </Panel>
  );
}
