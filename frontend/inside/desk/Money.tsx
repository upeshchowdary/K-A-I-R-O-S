"use client";
/** From sales to profit as a statement drawn in bars; the entries behind it; and what the shed is short of. */
import { AlertTriangle, ArrowRight, ChevronRight, ClipboardCheck } from "lucide-react";
import Link from "next/link";
import { useState } from "react";
import { useI18n } from "@/lib/i18n";
import { fill, rupee, shortDay } from "../words";
import { useStock, useWaiting, type Books } from "./data";
import { EntryTile, Tile } from "./icons";
import { TONE } from "./look";
import { Badge, Legend, Lined, Panel, Row, slide, Tabs, useSort } from "./parts";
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
  // every line is worth the same round sum; the row of lines is the farm's money, counted
  const unit = [1000, 2000, 5000, 10000, 20000, 50000].find((u) => (top - low) / u <= 90) ?? 100000;
  const lines = Math.ceil((top - low) / unit);
  const rows = [{ id: "sold", name: t.sold, value: sold, from: 0, to: sold, tone: TONE.sold as string }, ...parts.map((p, i) => { const before = sold - parts.slice(0, i).reduce((a, x) => a + x.value, 0); return { id: p.id, name: t.parts[p.id]!, value: -p.value, from: before - p.value, to: before, tone: TONE.spent as string }; }), { id: "profit", name: t.profit, value: profit, from: Math.min(0, profit), to: Math.max(0, profit), tone: profit < 0 ? TONE.loss : TONE.profit }];
  return (
    <Panel id="bridge" title={t.title} note={sold > 0 ? fill(t.lead, { n: Math.round((profit / sold) * 100) }) : t.none} className={s.w6} tools={<Tabs name={t.title} on={mode} set={setMode} items={(["now", "end"] as const).map((id) => ({ id, label: t.modes[id] }))} />}>
      <ul className={s.bridge}>{rows.map((r) => <li key={r.id} data-total={r.id === "sold" || r.id === "profit" || undefined}><span>{r.name}</span><Lined n={lines} fills={[{ from: (r.from - low) / unit, to: (r.to - low) / unit, tone: r.tone }]} /><strong>{rupee(r.value)}</strong></li>)}</ul>
      <Legend items={[]}>{fill(t.unit, { n: rupee(unit) })}</Legend>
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
  // on the phone: by day, newest first, each day with its sum
  const days: { day: string; total: number; rows: Books["entries"] }[] = [];
  for (const e of sorted.toSorted((a, z) => z.day.localeCompare(a.day)).slice(0, 7)) { const g = days.at(-1); if (g?.day === e.day) { g.rows.push(e); g.total += e.amount; } else days.push({ day: e.day, total: e.amount, rows: [e] }); }
  return (
    <Panel id="entries" title={t.title} note={fill(t.lead, { a: b.bills.have, b: b.bills.all })} className={s.w8} flush tools={<Tabs name={t.title} on={show} set={setShow} items={(["all", "sale", "expense", "unbilled"] as const).map((id) => ({ id, label: t.show[id] }))} />}>
      <div className={`${s.scroll} ${s.tall} ${s.wideOnly}`}><table className={s.table}><thead><tr>{th("what", t.what)}{th("date", t.date)}{th("type", t.type)}{th("proof", t.proof)}{th("amount", t.amount, true)}</tr></thead>
        <tbody>{sorted.map((e) => <Row key={e.id} {...slide}><th scope="row"><span className={s.who}><EntryTile kind={e.kind} category={e.category} />{e.what}</span></th><td>{shortDay(e.day)}</td><td>{type(e)}</td><td>{e.bill ? <Badge tone="good">{t.bill}</Badge> : <Badge tone="warn">{t.told}</Badge>}</td><td data-n="" className={e.amount > 0 ? s.up : undefined}>{e.amount > 0 ? "+" : ""}{rupee(e.amount)}</td></Row>)}{!sorted.length && <tr><td colSpan={5}>{t.none}</td></tr>}</tbody></table></div>
      <div className={s.phoneOnly}>{days.map((g) => <div key={g.day} className={s.daily}><h3>{shortDay(g.day)}<span>{g.total > 0 ? "+" : ""}{rupee(g.total)}</span></h3><ul className={s.list}>{g.rows.map((e) => <li key={e.id}><div><EntryTile kind={e.kind} category={e.category} /><span><strong>{e.what}</strong><small>{type(e)}{!e.bill && <em data-tone="warn">{t.told}</em>}</small></span><span><strong data-in={e.amount > 0 || undefined}>{e.amount > 0 ? "+" : ""}{rupee(e.amount)}</strong></span></div></li>)}</ul></div>)}{!sorted.length && <p className={s.none}>{t.none}</p>}</div>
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
  const asks = useWaiting();
  // one line is a round weight, never more than thirty of them
  const line = (need: number) => [0.05, 0.1, 0.2, 0.5, 1, 2, 5, 10, 20, 50].find((u) => need / u <= 30) ?? 100;
  return (
    <Panel id="stock" title={t.title} note={out ? fill(t.lead, { name: t.names[out.id] ?? out.id }) : t.ok} className={s.w4}>
      <ul className={s.stock}>{stock.map((x) => (
        <li key={x.id}>
          <p><strong>{t.names[x.id]}</strong>{x.short > 0 ? <Badge tone="bad"><AlertTriangle size={12} />{kg(x.short)} {t.short.toLowerCase()}</Badge> : <Badge tone="good">{t.enough}</Badge>}</p>
          <Lined n={x.need / line(x.need)} fills={[{ from: 0, to: x.have / line(x.need), tone: TONE.profit }, { from: x.have / line(x.need), to: (x.have + x.coming) / line(x.need), tone: "#9cc9b2" }]} />
          <small>{kg(x.have)} {t.have.toLowerCase()}{x.coming ? `, ${kg(x.coming)} ${t.coming.toLowerCase()}` : ""}, {fill(t.need, { n: kg(x.need) }).replace(/^of /, "")}</small>
          {x.buy && <div className={s.buy}><span><strong>{fill(t.buy, { n: x.buy.n, pack: kg(x.buy.pack), total: rupee(x.buy.total) })}</strong><small>{fill(t.seller, { seller: x.buy.seller })}</small></span><Link href="/app/inputs/quotes" className={s.button}>{t.quotes}</Link></div>}
        </li>
      ))}</ul>
      {asks.length > 0 && <div className={s.asks}><h3>{t.asks}</h3>{asks.slice(0, 2).map((a) => <Link key={a.id} href={`/app/actions/${a.id}`}><Tile icon={ClipboardCheck} tint="amber" /><span>{a.title}<small>{a.to}</small></span><strong>{rupee(a.total)}</strong><ChevronRight size={16} aria-hidden="true" /></Link>)}</div>}
    </Panel>
  );
}
