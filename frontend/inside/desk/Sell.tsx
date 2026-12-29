"use client";
/** Selling the standing crop. Every way to sell, counted in bags: green bags are the farmer's, amber ones are eaten by costs. Beside it, what the yards pay today against the government's price. */
import { ArrowRight, ArrowDownRight, ArrowUpRight } from "lucide-react";
import { motion } from "motion/react";
import Link from "@/inside/Link";
import { useState } from "react";
import { own as mineWords } from "@/lib/i18n/own";
import { useI18n } from "@/lib/i18n";
import { HARVEST_CONTEXT } from "@/lib/demo/markets";
import { useYardPrices } from "../board/data";
import { fill, rupee, shortDay } from "../words";
import { perBag, support, useLivePaddy, useWays, type MandiPrice, type Way } from "./data";
import { WayTile } from "./icons";
import { T, TONE } from "./look";
import { Button, ButtonLink, Ghost, Stepper } from "../kit";
import { useOwnFarm } from "../land/own";
import { useLoad } from "../trade/data";
import { above } from "../trade/mandi";
import { setTrade } from "../trade/store";
import { Badge, Drawer, Lined, Lines, Panel } from "./parts";
import { useFieldStates } from "./FieldTable";
import s from "./sell.module.css";
import d2 from "./desk.module.css";

export type Unit = "bag" | "q";
const per = (u: Unit, v: number) => Math.round(u === "bag" ? perBag(v) : v);

export function Offers({ unit }: { unit: Unit }) { return useOwnFarm() ? <OwnOffers unit={unit} /> : <SampleOffers unit={unit} />; }

/** On the farmer's own farm: what their bags bring at the prices of the day, for as many as they say. Nothing is guessed about costs. */
function OwnOffers({ unit }: { unit: Unit }) {
  const { d } = useI18n(), t = mineWords.sell, u = unit === "bag" ? d.inside.stage.units.perBag : d.inside.stage.units.perQ;
  const { bags: said, mine } = useLoad(), bags = mine ? said : 1, live = useLivePaddy(), none = live.near ? t.noPrice : t.noState;
  const ways = [...live.all.slice(0, 3).map((m) => ({ id: m.id, name: m.name, price: m.now, day: m.day })), { id: "govt", name: t.govt, price: support.price, day: "" }].map((w) => ({ ...w, total: Math.round(perBag(w.price) * bags) })).sort((a, b) => b.total - a.total), top = ways[0]!, most = Math.max(...ways.map((w) => w.total));
  return (
    <Panel id="sell" title={fill(bags === 1 ? t.bestOne : t.best, { n: bags, total: rupee(top.total), name: top.name })} note={live.all.length || live.status === "loading" ? t.before : none} className={d2.w8} flush>
      <ol className={s.offers}>{ways.map((w, i) => (
        <li key={w.id} data-best={i === 0 || undefined}><Link className={s.ownWay} href={w.id === "govt" ? "/app/markets/harvest" : `/app/markets/harvest?mandi=${encodeURIComponent(w.id)}`}>
          <WayTile id={w.id === "govt" ? "govt" : "tenali"} best={i === 0} /><span className={s.what}><strong>{w.name}</strong><small>{w.day ? fill(t.at, { price: rupee(per(unit, w.price)), unit: u, day: shortDay(w.day) }) : `${rupee(per(unit, w.price))} ${u}`}</small></span>
          <span className={s.bags}><Lined n={40} size="l" fills={[{ from: 0, to: (w.total / most) * 40, tone: i === 0 ? TONE.profit : "#86bd9f" }]} /></span><span className={s.keep}><strong>{rupee(w.total)}</strong></span>
        </Link></li>))}</ol>
      <div className={s.asking}><span>{t.ask}</span><Stepper label={t.bags} value={bags} set={(n) => setTrade({ bags: n })} min={1} max={3000} step={bags >= 100 ? 10 : bags >= 10 ? 5 : 1} unit={bags === 1 ? d.inside.trade.prices.one.bagOne : d.inside.trade.prices.one.bagUnit} /><ButtonLink look="main" href="/app/markets/harvest">{t.work}</ButtonLink></div>
    </Panel>
  );
}

function SampleOffers({ unit }: { unit: Unit }) {
  const { d } = useI18n();
  const t = d.inside.stage.offers, w = d.inside.desk.sell, u = unit === "bag" ? d.inside.stage.units.perBag : d.inside.stage.units.perQ;
  const ways = useWays();
  const [open, setOpen] = useState<Way | null>(null);
  const best = ways[0]!, next = ways[1]!;
  const name = (id: string) => (id === "govt" ? t.govt : w.ways[id]!);
  const most = Math.ceil(Math.max(...ways.map((x) => x.bags)));
  return (
    <Panel id="sell" title={t.title} note={fill(best.price < next.price ? t.though : t.lead, { a: cap(t.names[best.id]!), n: rupee(best.kept - next.kept), b: t.names[next.id]!, x: rupee(per(unit, next.price - best.price)), unit: u })} className={d2.w8} flush tools={<><Badge tone="plain">{fill(t.guess, { n: Math.round(best.bags) })}</Badge><Badge tone="plain">{t.sample}</Badge></>}>
      <ol className={s.offers}>{ways.map((x, i) => (
        <li key={x.id} data-best={i === 0 || undefined} data-over={x.over || undefined}>
          <button type="button" onClick={() => setOpen(x)}>
            <WayTile id={x.id} best={i === 0} />
            <span className={s.what}><strong>{name(x.id)}{i === 0 && <Badge tone="good">{w.best}</Badge>}</strong><small data-less={x.over || undefined}>{x.over ? fill(t.over, { day: shortDay(x.ends!) }) : fill(t.row, { price: rupee(per(unit, x.price)), unit: u, day: shortDay(x.day) })}</small></span>
            <span className={s.bags}><Lined n={most} size="l" fills={[{ from: 0, to: x.keptBags, tone: i === 0 ? TONE.profit : "#86bd9f" }, { from: x.keptBags, to: x.bags, tone: TONE.spent }]} /></span>
            <span className={s.keep}><strong>{rupee(x.kept)}</strong><small data-less={i > 0 || undefined}>{x.over ? t.ask : i ? rupee(x.kept - best.kept) : fill(t.bags, { a: Math.floor(x.keptBags), b: Math.round(x.bags) })}</small></span>
          </button>
        </li>
      ))}</ol>
      <ul className={`${d2.legend} ${s.key}`}><li><i data-kind="box" style={{ "--tone": TONE.profit } as React.CSSProperties} />{t.keep}</li><li><i data-kind="box" style={{ "--tone": TONE.spent } as React.CSSProperties} />{t.eaten}</li><li className={d2.unit}>{t.line}</li></ul>
      {open && (
        <Drawer title={name(open.id)} note={fill(w.sale, { day: shortDay(open.day) })} close={() => setOpen(null)}>
          <dl className={d2.sum}>
            <div><dt>{fill(w.sum, { q: open.quintal, price: rupee(open.price) })}</dt><dd>{rupee(open.gross)}</dd></div>
            {open.parts.map((p) => <div key={p.id}><dt>{w.parts[p.id]}</dt><dd>{rupee(-p.value)}</dd></div>)}
            <div data-total=""><dt>{w.keep}</dt><dd>{rupee(open.kept)}</dd></div>
          </dl>
          <Lined n={Math.ceil(open.bags)} size="l" fills={[{ from: 0, to: open.keptBags, tone: TONE.profit }, { from: open.keptBags, to: open.bags, tone: TONE.spent }]} />
          <ul className={d2.facts}><li>{fill(t.yours, { a: Math.floor(open.keptBags), b: Math.round(open.bags) })}</li><li>{open.id === "govt" ? t.basis : w.basis[open.basis]}</li>{open.id === "govt" ? <><li>{fill(t.dryTo, { n: support.water })}.</li><li>{fill(t.lossDry, { n: open.loss, m: support.water })}</li></> : open.loss > 0 && <li>{fill(w.loss, { n: open.loss })}</li>}</ul>
          <Link href="/app/markets" className={d2.go}>{w.open}<ArrowRight size={16} /></Link>
        </Drawer>
      )}
    </Panel>
  );
}
const cap = (x: string) => x.charAt(0).toUpperCase() + x.slice(1);

/** Where each yard's price stands between its five-week low and high, with the government's price as one line through them all. */
export function Board({ unit }: { unit: Unit }) {
  const live = useLivePaddy(), own = useOwnFarm(), { d } = useI18n();
  if (live.all.length > (own ? 0 : 1)) return <LiveBoard unit={unit} live={live} />;
  if (live.status === "loading") return <Waiting />;
  if (own) return <Panel id="board" title={mineWords.board.title} note={live.status !== "ready" ? mineWords.board.note : live.near ? mineWords.sell.noPrice : mineWords.sell.noState} className={d2.w4}><Button onClick={live.reload}>{d.inside.trade.prices.again}</Button></Panel>;
  return <SampleBoard unit={unit} />;
}
function Waiting() { const { d } = useI18n(); return <Panel id="board" title={d.inside.stage.live.title} className={d2.w4}><Ghost h="19rem" /></Panel>; }

/** What the mandis round the farm really paid, from the government's report of the day. */
function LiveBoard({ unit, live }: { unit: Unit; live: ReturnType<typeof useLivePaddy> }) {
  const { d } = useI18n();
  const t = d.inside.stage.live, b = d.inside.stage.board, u = unit === "bag" ? d.inside.stage.units.perBag : d.inside.stage.units.perQ;
  const [every, setEvery] = useState(false);
  const [open, setOpen] = useState<MandiPrice | null>(null);
  const over = live.all.filter((m) => above(m.now, support.price)).length;
  const rows = every ? live.all : live.all.slice(0, 5);
  const lo = Math.min(support.price, ...rows.map((m) => m.low)) - 30, hi = Math.max(support.price, ...rows.map((m) => m.high)) + 30;
  const at = (v: number) => ((v - lo) / (hi - lo)) * 100;
  const top = live.all[0]!;
  return (
    <Panel id="board" title={live.near ? t.title : mineWords.board.state} note={`${fill(t.lead, { name: top.name, price: rupee(per(unit, top.now)), unit: u })} ${over ? fill(live.all.length === 1 ? t.overAll : over === 1 ? t.overOne : t.over, { n: over, m: live.all.length }) : live.near ? t.none : mineWords.board.stateNone}`} className={d2.w4}>
      <div className={s.board}>
        <div className={s.line} data-left={at(support.price) < 45 || undefined} style={{ left: `${at(support.price)}%` }}><span>{fill(b.govt, { price: rupee(per(unit, support.price)) })}</span></div>
        <ul data-long={every || undefined}>{rows.map((m, i) => (
          <li key={m.id}><button type="button" onClick={() => setOpen(m)}>
            <span className={s.yard} data-live=""><strong>{m.name}</strong><b>{rupee(per(unit, m.now))}</b></span>
            <span className={s.track} aria-hidden="true"><i style={{ left: `${at(m.low)}%`, width: `${Math.max(1.5, at(m.high) - at(m.low))}%` }} /><motion.u initial={{ left: `${at(m.low)}%` }} whileInView={{ left: `${at(m.now)}%` }} viewport={{ once: true }} transition={{ type: "spring", stiffness: 120, damping: 18, delay: 0.12 + Math.min(i, 6) * 0.06 }} /></span>
          </button></li>
        ))}</ul>
      </div>
      {live.all.length > 5 && <button type="button" className={d2.more} aria-expanded={every} onClick={() => setEvery(!every)}>{every ? t.less : fill(t.more, { m: live.all.length })}</button>}
      <Moisture />
      <p className={d2.src}>{fill(t.source, { day: shortDay(live.day) })}{!live.near && ` ${mineWords.board.where}`}</p>
      {open && <Drawer title={open.name} note={fill(t.at, { district: open.district, day: shortDay(open.day) })} close={() => setOpen(null)}>
        <dl className={d2.sum}><div><dt>{t.usual}</dt><dd>{rupee(per(unit, open.now))} {u}</dd></div><div><dt>{t.low}</dt><dd>{rupee(per(unit, open.low))}</dd></div><div><dt>{t.high}</dt><dd>{rupee(per(unit, open.high))}</dd></div><div data-total=""><dt>{t.against}</dt><dd>{open.now > support.price ? "+" : ""}{rupee(per(unit, open.now) - per(unit, support.price))}</dd></div></dl>
        <Link href="/app/markets" className={d2.go}>{t.open}<ArrowRight size={16} /></Link>
      </Drawer>}
    </Panel>
  );
}

/** When the government's report cannot be read: the sample yards, and they say so. */
function SampleBoard({ unit }: { unit: Unit }) {
  const { d } = useI18n();
  const t = d.inside.stage.board, u = unit === "bag" ? d.inside.stage.units.perBag : d.inside.stage.units.perQ;
  const [open, setOpen] = useState<string | null>(null);
  const yards = useYardPrices().map((y) => { const known = y.days.flatMap((p) => (p.price ? [p.price] : [])); const now = known.at(-1)!; const week = y.days.slice(0, -7).findLast((p) => p.price)?.price ?? now; return { ...y, now, by: now - week, lo: Math.min(...known), hi: Math.max(...known) }; });
  const under = yards.filter((y) => y.now < support.price).length;
  const lo = Math.min(...yards.map((y) => y.lo)) - 12, hi = Math.max(support.price, ...yards.map((y) => y.hi)) + 14;
  const at = (v: number) => ((v - lo) / (hi - lo)) * 100;
  const one = yards.find((y) => y.id === open);
  return (
    <Panel id="board" title={t.title} tools={<Badge tone="plain">{d.inside.desk.sample}</Badge>} note={under === yards.length ? t.all : under ? fill(t.some, { n: under, m: yards.length }) : t.none} className={d2.w4}>
      <div className={s.board}>
        <div className={s.line} style={{ left: `${at(support.price)}%` }}><span>{fill(t.govt, { price: rupee(per(unit, support.price)) })}</span></div>
        <ul>{yards.map((y, i) => (
          <li key={y.id}><button type="button" onClick={() => setOpen(y.id)}>
            <span className={s.yard}><strong>{y.name}</strong><b>{rupee(per(unit, y.now))}</b><em data-by={Math.sign(y.by)}>{y.by > 0 ? <ArrowUpRight size={14} /> : y.by < 0 ? <ArrowDownRight size={14} /> : null}{y.by ? rupee(Math.max(1, per(unit, Math.abs(y.by)))) : ""}</em></span>
            <span className={s.track} aria-hidden="true"><i style={{ left: `${at(y.lo)}%`, width: `${at(y.hi) - at(y.lo)}%` }} /><motion.u initial={{ left: `${at(y.lo)}%` }} whileInView={{ left: `${at(y.now)}%` }} viewport={{ once: true }} transition={{ type: "spring", stiffness: 120, damping: 18, delay: 0.15 + i * 0.07 }} /></span>
          </button></li>
        ))}</ul>
      </div>
      <Moisture />
      <p className={d2.src}>{fill(t.source, { more: rupee(per(unit, support.gradeA - support.price)), unit: u })}</p>
      {one && (
        <Drawer title={one.name} note={`${rupee(per(unit, one.now))} ${u}, ${one.by ? fill(t.week, { by: `${one.by > 0 ? "+" : ""}${rupee(per(unit, one.by))}` }) : d.inside.desk.prices2.same}`} close={() => setOpen(null)}>
          <h3>{t.history}</h3>
          <Lines label={t.history} height={230} right={14} series={[{ id: one.id, tone: TONE.profit, area: true, points: one.days.map((p) => ({ x: T(p.day), y: p.price === null ? null : per(unit, p.price) })) }, { id: "govt", tone: TONE.sold, dash: true, points: one.days.map((p) => ({ x: T(p.day), y: per(unit, support.price) })) }]} from={T(one.days[0]!.day)} to={T(one.days.at(-1)!.day)} ticks={[0, 17, one.days.length - 1].map((i) => ({ at: T(one.days[i]!.day), text: shortDay(one.days[i]!.day) }))} format={(v) => `₹${new Intl.NumberFormat("en-IN").format(v)}`} marks={one.days.map((p) => T(p.day))} tip={(i) => <><strong>{one.days[i]!.price ? rupee(per(unit, one.days[i]!.price!)) : d.inside.desk.prices.closed}</strong><p>{shortDay(one.days[i]!.day)}</p></>} />
          <ul className={d2.lines}>{one.days.slice(-7).reverse().map((p) => <li key={p.day}><span>{shortDay(p.day)}</span><strong>{p.price ? rupee(per(unit, p.price)) : d.inside.desk.prices.closed}</strong></li>)}</ul>
        </Drawer>
      )}
    </Panel>
  );
}

/** The one number that opens or closes the government centre: how much water is still in the grain. */
function Moisture() {
  const { d } = useI18n();
  const t = d.inside.stage.moist;
  const ripe = useFieldStates().find((f) => f.id === HARVEST_CONTEXT.fieldId);
  const now = Number.parseFloat(ripe?.reading?.value ?? "");
  if (!Number.isFinite(now)) return null;
  const top = 26, end = 12, lines = (top - end) * 2, at = (v: number) => (top - v) * 2;
  return (
    <div className={s.moist}>
      <p><strong>{t.title}</strong><b>{fill(t.now, { n: now })}</b></p>
      <div><Lined n={lines} fills={[{ from: at(support.water), to: lines, tone: TONE.profit }, { from: at(now) - 0.5, to: at(now) + 0.5, tone: "#14201a" }]} /><i style={{ left: `${(at(now) / lines) * 100}%` }} /></div>
      <small><strong>{fill(t.limit, { n: support.water })}</strong> {t.limitNote}</small>
    </div>
  );
}
