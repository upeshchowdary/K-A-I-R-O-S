"use client";
/** Four questions on one pane: where to sell, what prices do, where money went, what the week brings. Each opens with its answer. */
import { AnimatePresence, motion } from "motion/react";
import { useMemo, useState } from "react";
import { useNow } from "@/grain/app/now";
import { useI18n } from "@/lib/i18n";
import { useSeasonBoard, useWaysToSell, useWeekAhead, useYardPrices } from "../board/data";
import { scrub, useSize } from "../charts/kit";
import { dayTag, fill, rupee, shortDay } from "../words";
import s from "./live.module.css";

const TABS = ["sell", "prices", "costs", "ahead"] as const;
type Tab = (typeof TABS)[number];
export function Business() {
  const { d } = useI18n();
  const t = d.inside.today;
  const [tab, setTab] = useState<Tab>("sell");
  const Body = { sell: Sell, prices: Prices, costs: Costs, ahead: Ahead }[tab];
  return (
    <section className={s.business} aria-label={t.tabsLabel}>
      <div className={s.tabs} role="tablist" aria-label={t.tabsLabel}>{TABS.map((x) => <button key={x} type="button" role="tab" id={`tab-${x}`} aria-selected={x === tab} aria-controls="pane" tabIndex={x === tab ? 0 : -1} onClick={() => setTab(x)} onKeyDown={(e) => { const by = e.key === "ArrowRight" ? 1 : e.key === "ArrowLeft" ? -1 : 0; if (!by) return; const n = TABS[(TABS.indexOf(tab) + by + TABS.length) % TABS.length]!; setTab(n); document.getElementById(`tab-${n}`)?.focus(); }}>{x === tab && <motion.i layoutId="tab" transition={{ type: "spring", stiffness: 420, damping: 36 }} />}<span>{t.tabs[x]}</span></button>)}</div>
      <AnimatePresence mode="wait" initial={false}><motion.div key={tab} id="pane" role="tabpanel" aria-labelledby={`tab-${tab}`} className={s.pane} initial={{ opacity: 0, y: 10, filter: "blur(6px)" }} animate={{ opacity: 1, y: 0, filter: "blur(0px)" }} exit={{ opacity: 0, y: -6, filter: "blur(6px)", transition: { duration: 0.13 } }} transition={{ duration: 0.36, ease: [0.22, 1, 0.36, 1] }}><Body /></motion.div></AnimatePresence>
    </section>
  );
}

function Sell() {
  const { d } = useI18n();
  const t = d.inside.today;
  const ways = useWaysToSell();
  const best = ways[0]!;
  const yard = ways.find((x) => x.id === "guntur") ?? ways.at(-1)!;
  const top = Math.max(...ways.map((x) => x.gross));
  return (
    <>
      <p className={s.answer}>{fill(best.price < yard.price ? t.sellTwist : t.sellBest, { best: t.ways[best.id]!, less: rupee(yard.price - best.price), more: rupee(best.kept - yard.kept), yard: t.ways[yard.id]! })}</p>
      <ul className={s.ways}>{ways.map((x, i) => <li key={x.id} data-best={i === 0 || undefined}><p><span>{t.ways[x.id]}</span><b>{rupee(x.kept)}</b></p><div style={{ width: `${(x.gross / top) * 100}%`, "--i": i } as React.CSSProperties} aria-hidden="true"><i style={{ flex: x.kept }} /><u style={{ flex: x.cost }} /></div><small>{fill(t.sellRow, { price: rupee(x.price), cost: rupee(x.cost) })}</small></li>)}</ul>
    </>
  );
}

function Prices() {
  const { d } = useI18n();
  const t = d.inside.today;
  const yards = useYardPrices();
  const [pick, setPick] = useState(yards[0]!.id);
  const [at, setAt] = useState<number | null>(null);
  const [ref, w, h] = useSize();
  const n = yards[0]!.days.length;
  const g = useMemo(() => { const all = yards.flatMap((y) => y.days.flatMap((p) => (p.price ? [p.price] : []))); const lo = Math.min(...all), hi = Math.max(...all); const x = (i: number) => 4 + (i / (n - 1)) * Math.max(1, w - 14); const y = (v: number) => 14 + (1 - (v - lo) / (hi - lo)) * Math.max(1, h - 44); return { x, y, path: (days: { price: number | null }[]) => days.reduce((a, p, i) => (p.price ? `${a}${a ? "L" : "M"}${x(i).toFixed(1)} ${y(p.price).toFixed(1)}` : a), "") }; }, [yards, w, h, n]);
  const mine = yards.find((y) => y.id === pick)!;
  const known = mine.days.flatMap((p, i) => (p.price ? [{ i, price: p.price }] : []));
  const last = known.at(-1)!, change = last.price - known[0]!.price;
  const seen = at !== null ? known.reduce((a, p) => (Math.abs(p.i - at) < Math.abs(a.i - at) ? p : a)) : last;
  return (
    <>
      <p className={s.answer}>{at !== null ? `${shortDay(mine.days[seen.i]!.day)}, ${mine.name}: ${rupee(seen.price)}` : fill(change >= 0 ? t.pricesUp : t.pricesDown, { yard: mine.name, price: rupee(last.price), by: rupee(Math.abs(change)) })}</p>
      <div className={s.chips}>{yards.map((y) => <button key={y.id} type="button" aria-pressed={y.id === pick} onClick={() => setPick(y.id)}>{y.name}</button>)}</div>
      <div ref={ref} className={s.plot} role="img" aria-label={t.prices} {...scrub(n, Array.from({ length: n }, (_, i) => g.x(i)), at, setAt)}>
        {w > 0 && <svg aria-hidden="true">{yards.filter((y) => y.id !== pick).map((y) => <path key={y.id} d={g.path(y.days)} className={s.faint} />)}<g key={pick} className={s.wipe}><path d={g.path(mine.days)} className={s.halo} /><path d={g.path(mine.days)} className={s.beam} stroke="#ffc65c" /></g><circle cx={g.x(seen.i)} cy={g.y(seen.price)} r="11" fill="#ffc65c" opacity=".22" /><circle cx={g.x(seen.i)} cy={g.y(seen.price)} r="4.500" fill="#fff" className={s.dot} /><text x="2" y={h - 3}>{shortDay(mine.days[0]!.day)}</text><text x={w - 2} y={h - 3} textAnchor="end">{shortDay(mine.days.at(-1)!.day)}</text></svg>}
      </div>
      <p className={s.src}>{t.samplePrices}</p>
    </>
  );
}

function Costs() {
  const { d } = useI18n();
  const t = d.inside.today;
  const { costs, spent } = useSeasonBoard();
  const [on, setOn] = useState(costs[0]!.id);
  const c = costs.find((x) => x.id === on)!;
  return (
    <>
      <p className={s.answer}>{t.parts[c.id]}: {rupee(c.amount)}, {Math.round((c.amount / spent) * 100)}%</p>
      <div className={s.cols}>{costs.map((x, i) => <button key={x.id} type="button" aria-pressed={x.id === on} aria-label={`${t.parts[x.id]}, ${rupee(x.amount)}`} onPointerEnter={() => setOn(x.id)} onFocus={() => setOn(x.id)} onClick={() => setOn(x.id)}><span><i style={{ height: `${(x.amount / costs[0]!.amount) * 100}%`, "--i": i } as React.CSSProperties} /></span><small>{t.parts[x.id]!.split(" ")[0]}</small></button>)}</div>
    </>
  );
}

function Ahead() {
  const { d } = useI18n();
  const t = d.inside.today;
  const { days, status } = useWeekAhead();
  const now = useNow().getTime();
  if (!days.length) return <p className={s.answer}>{status === "error" ? t.weatherFail : t.weatherWait}</p>;
  const lo = Math.min(...days.map((x) => x.tMin)), hi = Math.max(...days.map((x) => x.tMax));
  const at = (v: number) => ((v - lo) / Math.max(1, hi - lo)) * 100;
  const wet = days.find((x) => (x.rainMm ?? 0) >= 1);
  const ms = (x: string) => Date.parse(x + "T06:00:00+05:30");
  return (
    <>
      <p className={s.answer}>{wet ? fill((wet.rainMm ?? 0) >= 10 ? t.wet : t.shower, { day: dayTag(ms(wet.date), now) }) : t.dry}</p>
      <ul className={s.days}>{days.map((x, i) => <li key={x.date}><b>{Math.round(x.tMax)}°</b><span aria-hidden="true"><i style={{ bottom: `${at(x.tMin)}%`, top: `${100 - at(x.tMax)}%`, "--i": i } as React.CSSProperties} data-wet={(x.rainMm ?? 0) >= 1 || undefined} /></span><small>{Math.round(x.tMin)}°</small><em>{i === 0 ? t.now : dayTag(ms(x.date), now).slice(0, 3)}</em><small data-wet={(x.rainMm ?? 0) >= 1 || undefined}>{(x.rainMm ?? 0) >= 1 ? `${Math.round(x.rainMm!)} mm` : t.dryDay}</small></li>)}</ul>
      <p className={s.src}>{t.weatherFrom}</p>
    </>
  );
}
