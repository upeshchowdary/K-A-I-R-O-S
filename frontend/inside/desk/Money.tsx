"use client";
/** From sales to profit as a statement drawn in counted lines, and what the shed is short of. */
import { AlertTriangle, ChevronRight, ClipboardCheck } from "lucide-react";
import Link from "@/inside/Link";
import { useState } from "react";
import { own as mineWords } from "@/lib/i18n/own";
import { useI18n } from "@/lib/i18n";
import { fill, rupee } from "../words";
import { useStock, useWaiting, type Books } from "./data";
import { useOwnFarm } from "../land/own";
import { beyond } from "../trade/sums";
import { Tile } from "./icons";
import { TONE } from "./look";
import { Badge, Legend, Lined, Panel, Tabs } from "./parts";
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
  const unit = [1000, 2000, 5000, 10000, 20000, 50000, 100000].find((u) => (top - low) / u <= 90) ?? beyond(top - low, 90);
  const lines = Math.ceil((top - low) / unit);
  const rows = [{ id: "sold", name: t.sold, value: sold, from: 0, to: sold, tone: TONE.sold as string }, ...parts.map((p, i) => { const before = sold - parts.slice(0, i).reduce((a, x) => a + x.value, 0); return { id: p.id, name: t.parts[p.id]!, value: -p.value, from: before - p.value, to: before, tone: TONE.spent as string }; }), { id: "profit", name: t.profit, value: profit, from: Math.min(0, profit), to: Math.max(0, profit), tone: profit < 0 ? TONE.loss : TONE.profit }];
  return (
    <Panel id="bridge" title={t.title} note={sold > 0 ? `${fill(t.lead, { n: Math.round((profit / sold) * 100) })}${b.perBag ? ` ${fill(d.inside.stage.cost, { a: rupee(b.perBag.cost), b: rupee(b.perBag.price) })}` : ""}` : t.none} className={s.w5} tools={<Tabs name={t.title} on={mode} set={setMode} items={(["now", "end"] as const).map((id) => ({ id, label: t.modes[id] }))} />}>
      <ul className={s.bridge}>{rows.map((r) => <li key={r.id} data-total={r.id === "sold" || r.id === "profit" || undefined}><span>{r.name}</span><Lined n={lines} fills={[{ from: (r.from - low) / unit, to: (r.to - low) / unit, tone: r.tone }]} /><strong>{rupee(r.value)}</strong></li>)}</ul>
      <Legend items={[]}>{fill(t.unit, { n: rupee(unit) })}</Legend>
    </Panel>
  );
}

export function Stock() {
  const { d } = useI18n(), farm = useOwnFarm();
  const t = d.inside.desk.stock;
  const stock = useStock();
  const kg = (n: number) => (n < 1 ? `${Math.round(n * 1000)} g` : `${n} kg`);
  const out = stock.find((x) => x.short > 0);
  const asks = useWaiting();
  if (farm && !stock.length) return <Panel id="stock" title={mineWords.stock.none} note={mineWords.stock.note} className={s.w4}><Link href="/app/inputs" className={s.button}>{mineWords.stock.add}</Link></Panel>;
  // one line is a round weight, never more than thirty of them
  const line = (need: number) => [0.05, 0.1, 0.2, 0.5, 1, 2, 5, 10, 20, 50].find((u) => need / u <= 30) ?? 100;
  return (
    <Panel id="stock" title={t.title} note={out ? fill(t.lead, { name: out.name }) : t.ok} className={s.w4}>
      <ul className={s.stock}>{stock.map((x) => (
        <li key={x.id}>
          <p><strong>{x.name}</strong>{x.short > 0 ? <Badge tone="bad"><AlertTriangle size={12} />{kg(x.short)} {t.short.toLowerCase()}</Badge> : <Badge tone="good">{t.enough}</Badge>}</p>
          <Lined n={x.need / line(x.need)} fills={[{ from: 0, to: x.have / line(x.need), tone: TONE.profit }, { from: x.have / line(x.need), to: (x.have + x.coming) / line(x.need), tone: "#9cc9b2" }]} />
          <small>{kg(x.have)} {t.have.toLowerCase()}{x.coming ? `, ${kg(x.coming)} ${t.coming.toLowerCase()}` : ""}, {fill(t.need, { n: kg(x.need) }).replace(/^of /, "")}</small>
          {x.buy && <div className={s.buy}><span><strong>{fill(t.buy, { n: x.buy.n, pack: kg(x.buy.pack), total: rupee(x.buy.total) })}</strong><small>{fill(t.seller, { seller: x.buy.seller })}</small></span><Link href="/app/inputs/quotes" className={s.button}>{t.quotes}</Link></div>}
        </li>
      ))}</ul>
      {asks.length > 0 && <div className={s.asks}><h3>{t.asks}</h3>{asks.slice(0, 2).map((a) => <Link key={a.id} href={`/app/actions/${a.id}`}><Tile icon={ClipboardCheck} tint="amber" /><span>{a.title}<small>{a.to}</small></span><strong>{rupee(a.total)}</strong><ChevronRight size={16} aria-hidden="true" /></Link>)}</div>}
    </Panel>
  );
}
