"use client";
/** Sell now or wait, and where? Every way to sell in counted bags. Change what a cost really is on your road, and the bags, the money and the order of the ways follow at once. */
import { ArrowRight, CalendarCheck, Factory, Landmark, NotebookPen, Plus, RotateCcw, Store, TriangleAlert, Warehouse, X, type LucideIcon } from "lucide-react";
import { motion } from "motion/react";
import Link from "@/inside/Link";
import { useSearchParams } from "next/navigation";
import { useEffect, useState } from "react";
import { usePageControl } from "@/lib/assistant/store";
import { formatMoney } from "@/lib/format";
import { own as mineWords } from "@/lib/i18n/own";
import { useI18n } from "@/lib/i18n";
import { useDaysAhead, useLivePaddy, perBag, support } from "../desk/data";
import { TONE } from "../desk/look";
import { Money } from "../desk/Season";
import { Badge, Button, ButtonLink, desk, Drawer, kit, Lined, Note, PageHead, Panel, say, Select, slide, Stepper, Tile } from "../kit";
import { fill, rupee, shortDay } from "../words";
import { useOwnFarm } from "../land/own";
import { usePlan } from "./acts";
import { useLoad, useMyWays, type MyWay } from "./data";
import { Nav } from "./Nav";
import { Units } from "./Prices";
import { setTrade, useTrade, type WayCosts } from "./store";
import { priceFor } from "./sums";
import s from "./harvest.module.css";

const ICON: Record<MyWay["kind"], LucideIcon> = { govt: Landmark, mill: Factory, yard: Store, store: Warehouse, live: Store };
const R = (paise: number) => paise / 100;

export function Harvest() {
  const { d } = useI18n();
  const t = d.inside.trade.harvest;
  const asked = useSearchParams().get("mandi");
  const ways = useMyWays(), { bags, load, mine: said } = useLoad(), farm = useOwnFarm(), [guess, setGuess] = useState(20), mw = mineWords.harvest;
  const live = useLivePaddy();
  const unit = useTrade((x) => x.unit), mandis = useTrade((x) => x.mandis), costs = useTrade((x) => x.costs);
  const [on, setOn] = useState<string | null>(asked);
  const [sheet, setSheet] = useState(false);
  // a mandi carried over from Prices joins the list, once
  useEffect(() => { if (asked && /^IN-AP\.mkt\.[a-z0-9-]+$/.test(asked) && !useTrade.getState().mandis.includes(asked)) setTrade({ mandis: [...useTrade.getState().mandis, asked].slice(-12) }); }, [asked]);
  usePageControl("harvest", (p) => {
    const old = { "ho-a": "guntur", "ho-b": "tenali", "ho-c": "mill", "ho-d": "store" }[String(p.chosenOptionId)];
    if (old) setOn(old);
    if (p.openEdit === true) setSheet(true);
    if (p.resetAssumptions === true) setTrade({ costs: {} });
    if (Number(p.quantity) > 0) setTrade({ bags: Math.max(1, Math.round(Number(p.quantity) / 0.75)) });
  });
  const name = (w: MyWay) => w.name ?? (w.id === "govt" ? d.inside.stage.offers.govt : d.inside.desk.sell.ways[w.id]!);
  const sure = ways.filter((w) => !w.block && !w.missing), best = sure[0] ?? ways[0]!, top = ways.find((w) => !w.missing) ?? best;
  const one = ways.find((w) => w.id === on) ?? best;
  const most = Math.ceil(Math.max(...ways.map((w) => w.sum.bags)));
  const each = most > 140 ? Math.ceil(most / 70) : 1;
  const price = (paise: number) => rupee(unit === "bag" ? perBag(R(paise)) : R(paise)), per = unit === "bag" ? d.inside.trade.prices.perBag : d.inside.trade.prices.perQ;
  const open = (id: string) => { setOn(id); if (innerWidth <= 1279) setSheet(true); };
  const changed = Object.keys(costs).length > 0;
  const back = () => { const old = useTrade.getState().costs; setTrade({ costs: {} }); say(farm ? mw.back : t.putBack, () => setTrade({ costs: old })); };
  const free = live.all.filter((m) => !mandis.includes(m.id));
  if (farm && !said) return <><div className={s.top}><Nav of="markets" /></div><PageHead title={mineWords.sell.ask} note={mineWords.sell.askNote} /><Panel id="bags" title={mineWords.sell.bags}><div className={s.asking}><Stepper label={mineWords.sell.bags} value={guess} set={setGuess} min={1} max={3000} step={guess >= 100 ? 10 : 5} unit={guess === 1 ? d.inside.trade.prices.one.bagOne : d.inside.trade.prices.one.bagUnit} /><Button big look="main" onClick={() => setTrade({ bags: guess })}>{mineWords.sell.set}</Button></div></Panel></>;
  return (
    <>
      <div className={s.top}><Nav of="markets" /><span><Units /></span></div>
      <PageHead title={!sure.length ? mw.lead : fill(t.lead, { name: cap(t.at[best.id] ?? name(best)), n: rupee(R(best.sum.kept)) })} note={!sure.length ? mw.leadNote : cap(top.id !== best.id && top.block ? fill(top.block.kind === "offer" ? t.ifOffer : t.ifLoan, { name: t.at[top.id] ?? name(top), n: rupee(R(top.sum.kept - best.sum.kept)), day: shortDay(top.block.day) }) : !sure[1] ? mw.oneNote : fill(t.leadNote, { n: rupee(R(best.sum.kept - sure[1].sum.kept)), name: t.at[sure[1].id] ?? name(sure[1]) }))}>
        <span className={s.load}><span>{t.bags}</span><Stepper label={t.bags} value={bags} min={1} max={3000} step={bags >= 200 ? 10 : 1} unit={bags === 1 ? d.inside.trade.prices.one.bagOne : d.inside.trade.prices.one.bagUnit} set={(n) => setTrade({ bags: n })} /></span>
      </PageHead>
      <div className={kit.grid}>
        <div className={`${desk.w8} ${kit.stack}`}>
        <Panel id="ways" title={farm ? mw.title : t.title} note={t.note} flush tools={changed ? <Button look="plain" icon={RotateCcw} onClick={back}>{t.reset}</Button> : farm ? undefined : <Badge tone="plain">{t.sample}</Badge>}>
          <ol className={s.ways}>{ways.map((w) => { const first = w.id === best.id && sure.length > 0; return (
            <motion.li key={w.id} {...slide} data-on={w.id === one.id || undefined} data-best={first || undefined}>
              <button type="button" aria-pressed={w.id === one.id} onClick={() => open(w.id)}>
                <Tile icon={ICON[w.kind]} tint={first ? "green" : "plain"} />
                <span className={s.what}><strong>{name(w)}{first && <Badge tone="good">{t.best}</Badge>}{w.block && <Badge tone="warn">{t.blocks[w.block.kind]}</Badge>}{w.missing && <Badge tone="warn">{t.missing}</Badge>}</strong><small>{farm && w.kind === "govt" ? `${price(w.now.price)} ${per}` : fill(w.reported ? t.reported : t.row, { price: price(w.now.price), unit: per, day: shortDay(w.reported ?? w.day) })}{w.changed && `, ${t.yours}`}</small></span>
                <span className={s.bags}><Lined n={most / each} size="l" fills={[{ from: 0, to: w.sum.keptBags / each, tone: first ? TONE.profit : w.block || w.missing ? "#b9cfc3" : "#86bd9f" }, { from: w.sum.keptBags / each, to: w.sum.bags / each, tone: w.block || w.missing ? "#ecc893" : TONE.spent }]} /></span>
                <span className={s.keep}><strong><Money value={R(w.sum.kept)} /></strong><small data-less={w.sum.kept < best.sum.kept || undefined}>{w.id === best.id ? fill(d.inside.stage.offers.bags, { a: Math.floor(w.sum.keptBags), b: Math.round(w.sum.bags) }) : `${w.sum.kept > best.sum.kept ? "+" : ""}${rupee(R(w.sum.kept - best.sum.kept))}`}</small></span>
              </button>
            </motion.li>); })}</ol>
          <div className={s.foot}>
            <ul className={desk.legend}><li><i data-kind="box" style={{ "--tone": TONE.profit } as React.CSSProperties} />{d.inside.stage.offers.keep}</li><li><i data-kind="box" style={{ "--tone": TONE.spent } as React.CSSProperties} />{d.inside.stage.offers.eaten}</li><li>{each === 1 ? d.inside.stage.offers.line : fill(t.lines, { n: each })}</li></ul>
            {free.length > 0 && <label className={s.add}><Plus size={17} aria-hidden="true" /><Select aria-label={t.add} value="" onChange={(e) => { const id = e.target.value; if (!id) return; setTrade({ mandis: [...mandis, id].slice(-12) }); open(id); }}><option value="">{t.add}</option>{free.map((m) => <option key={m.id} value={m.id}>{`${m.name}, ${price(m.now * 100)}, ${shortDay(m.day)}`}</option>)}</Select></label>}
          </div>
        </Panel>
        <Wait ways={ways} best={best} load={load} price={price} per={per} />
        <When />
        </div>
        <div className={`${desk.w4} ${s.beside}`}><Panel id="mine" title={name(one)} note={t.mine}><Sums w={one} per={per} load={load} title={name(one)} /></Panel></div>
      </div>
      {sheet && <Drawer title={name(one)} note={t.mine} close={() => setSheet(false)}><Sums w={one} per={per} load={load} title={name(one)} shows /></Drawer>}
    </>
  );
}
const exact = (v: number) => v.toLocaleString("en-IN", { maximumFractionDigits: 2 });
const cap = (x: string) => x.charAt(0).toUpperCase() + x.slice(1);

/** One way with every figure in the farmer's hand. */
function Sums({ w, per, load, title, shows }: { w: MyWay; per: string; load: number; title: string; shows?: boolean }) {
  const { d } = useI18n();
  const t = d.inside.trade.harvest, f = t.fields;
  const unit = useTrade((x) => x.unit), costs = useTrade((x) => x.costs), k = unit === "bag" ? 0.75 : 1, paise = (v: number) => Math.round(v * 100);
  const plan = usePlan(), farm = useOwnFarm(), mw = mineWords.harvest;
  const set = (p: WayCosts) => setTrade({ costs: { ...costs, [w.id]: { ...costs[w.id], ...p } } });
  const put = () => { const old = costs; setTrade({ costs: Object.fromEntries(Object.entries(costs).filter(([id]) => id !== w.id)) }); say(t.putBack, () => setTrade({ costs: old })); };
  const drop = () => { const old = useTrade.getState(); setTrade({ mandis: old.mandis.filter((x) => x !== w.id), costs: Object.fromEntries(Object.entries(costs).filter(([id]) => id !== w.id)) }); say(fill(t.dropped, { name: title }), () => setTrade({ mandis: old.mandis, costs: old.costs })); };
  const big = Math.max(3000, Math.ceil((load / 3800) * 60) * 100);
  const n = w.now, q = w.sum;
  return (
    <div className={s.sums}>
      {shows && <div className={s.show}><strong><Money value={R(q.kept)} /></strong><small>{fill(t.of, { a: Math.floor(q.keptBags), b: Math.round(q.bags) })}</small><Lined n={Math.min(140, Math.ceil(q.bags))} size="l" fills={[{ from: 0, to: q.keptBags * Math.min(1, 140 / q.bags), tone: TONE.profit }, { from: q.keptBags * Math.min(1, 140 / q.bags), to: q.bags * Math.min(1, 140 / q.bags), tone: TONE.spent }]} /></div>}
      {w.block && <Note tone="warn" icon={TriangleAlert}>{fill(t.why[w.block.kind], { day: shortDay(w.block.day) })}</Note>}
      {w.missing && <Note tone="warn" icon={TriangleAlert}>{t.why.missing}</Note>}
      <Dial label={fill(f.price, { unit: per })} before="₹" value={Math.round(R(n.price) * k)} max={Math.round(((R(w.base.price) * k) * 1.4) / 10) * 10} min={Math.round(((R(w.base.price) * k) * 0.6) / 10) * 10} step={5} set={(v) => set({ price: Math.round((v * 100) / k) })} fixed={w.kind === "govt" ? t.fixed : undefined} />
      <Dial label={f.transport} before="₹" value={R(n.transport)} max={big} step={50} set={(v) => set({ transport: paise(v) })} eats={R(n.transport)} />
      <Dial label={f.drying} before="₹" value={R(n.drying)} max={Math.round(big / 100 / 2) * 100} step={50} set={(v) => set({ drying: paise(v) })} eats={R(n.drying)} />
      {(w.kind === "store" || n.storage > 0) && <Dial label={f.storage} before="₹" value={R(n.storage)} max={big} step={50} set={(v) => set({ storage: paise(v) })} eats={R(n.storage)} />}
      <Dial label={f.fees} after="%" value={n.fees} max={8} step={0.5} set={(v) => set({ fees: v })} eats={R(q.fees)} />
      <Dial label={f.loss} after="%" value={Math.round(n.loss * 10) / 10} max={15} step={0.5} set={(v) => set({ loss: v })} note={fill(f.lossNote, { n: Math.round(q.bags), m: Math.round((load * 4) / 300) })} />
      <dl className={`${desk.sum} ${s.total}`}><div><dt>{/* to the paisa, so that anybody who multiplies gets the figure beside it */ unit === "bag" ? fill(t.sold, { n: exact(q.bags), price: formatMoney(Math.round(n.price * k)) }) : fill(t.soldQ, { n: exact(q.left / 100), price: formatMoney(n.price) })}</dt><dd>{rupee(R(q.gross))}</dd></div>{n.grade > 0 && <div><dt>{f.grade}</dt><dd>{rupee(-R(n.grade))}</dd></div>}<div><dt>{t.costs}</dt><dd>{rupee(-R(q.costs - n.grade))}</dd></div><div data-total=""><dt>{t.keep}</dt><dd>{rupee(R(q.kept))}</dd></div></dl>
      <p className={s.basis}>{w.kind === "live" ? fill(farm ? mw.live : t.basis.live!, { day: shortDay(w.reported!) }) : w.kind === "govt" ? fill(t.basis.support!, { season: support.season, n: support.water }) : t.basis[w.basis]} {w.changed ? t.saved : farm ? mw.yours : t.sampleCosts}</p>
      <div className={s.acts}>
        <Button look="main" icon={CalendarCheck} disabled={w.missing || q.kept <= 0} onClick={() => say(fill(t.planned, { name: title }), plan({ sale: fill(farm ? mw.planSale : t.planSale, { name: title }), costs: fill(farm ? mw.planCosts : t.planCosts, { name: title }), day: w.day, gross: q.gross, spend: q.costs, quintal: q.left / 100 }))}>{t.plan}</Button>
        <ButtonLink icon={NotebookPen} href={`/app/money/entries/new?${new URLSearchParams({ kind: "sale", season: "ssn-kharif-2026", qty: String(q.left / 100), unit: "quintal", amount: String(R(q.gross)), ...(w.kind === "govt" || w.kind === "mill" || w.kind === "live" ? { vendor: title } : {}) })}`}>{t.record}</ButtonLink>
        {w.changed && <Button look="plain" icon={RotateCcw} onClick={put}>{t.resetOne}</Button>}{w.kind === "live" && <Button look="plain" icon={X} onClick={drop}>{t.drop}</Button>}
      </div>
    </div>
  );
}

/** A figure to type or to slide. The lines beside it move while the finger does. */
function Dial({ label, value, set, min = 0, max, step, before, after, eats, note, fixed }: { label: string; value: number; set: (v: number) => void; min?: number; max: number; step: number; before?: string; after?: string; eats?: number; note?: string; fixed?: string }) {
  const [typed, setTyped] = useState<string | null>(null);
  const top = Math.max(max, value), low = Math.min(min, value);
  return (
    <div className={s.dial}>
      <label><span>{label}{fixed && <small>{fixed}</small>}</span>{fixed ? <b>{before}{value.toLocaleString("en-IN")}</b> : <span className={s.type}>{before}<input inputMode="decimal" size={6} aria-label={label} value={typed ?? value.toLocaleString("en-IN", { maximumFractionDigits: 2 })} onFocus={(e) => e.target.select()} onChange={(e) => { const x = e.target.value.replace(/[^\d.]/g, "").slice(0, 7); setTyped(x); const v = Number(x); if (x && Number.isFinite(v)) set(after ? Math.min(60, v) : v); else if (!x) set(0); }} onBlur={() => setTyped(null)} />{after}</span>}</label>
      {!fixed && <input type="range" aria-label={label} aria-valuetext={`${before ?? ""}${value.toLocaleString("en-IN")}${after ?? ""}`} min={low} max={top} step={step} value={value} style={{ "--at": `${((value - low) / (top - low || 1)) * 100}%` } as React.CSSProperties} onChange={(e) => { setTyped(null); set(Number(e.target.value)); }} />}
      {(note || (after && eats)) ? <small>{note ?? rupee(-(eats ?? 0))}</small> : null}
    </div>
  );
}

/** Waiting, without guessing any price: what a bag would have to fetch later for the wait to have paid. */
function Wait({ ways, best, load, price, per }: { ways: MyWay[]; best: MyWay; load: number; price: (paise: number) => string; per: string }) {
  const { d } = useI18n();
  const t = d.inside.trade.harvest.wait;
  const store = ways.find((w) => w.kind === "store");
  if (!store) return null;
  const need = priceFor(best.sum.kept, load, store.now);
  if (need === null) return null;
  const base = best.now.price, rise = need - base;
  return (
    <Panel id="wait" title={t.title} note={t.note}>
      <div className={s.wait}>
        <p><small>{fill(t.now, { name: cap(d.inside.trade.harvest.at[best.id] ?? best.name ?? ""), day: shortDay(best.day) })}</small><strong>{price(base)}</strong><span>{per}</span></p>
        <span aria-hidden="true"><ArrowRight size={22} /></span>
        <p data-need=""><small>{fill(t.need, { day: shortDay(store.day) })}</small><strong>{price(need)}</strong><span>{per}</span></p>
      </div>
      <p className={s.say}>{fill(rise > 0 ? t.say : t.less, { by: price(Math.abs(rise)), unit: per, cost: rupee(R(store.sum.costs)), loss: Math.round(store.now.loss * 10) / 10 })} {store.block && fill(t.loan, { day: shortDay(store.block.day) })}</p>
      <p className={desk.src}>{t.know}</p>
    </Panel>
  );
}

function When() {
  const { d } = useI18n();
  const t = d.inside.trade.harvest.when;
  const { days, dry, lastDry } = useDaysAhead();
  return <Panel id="when" title={t.title}><p className={s.say}>{!days.length ? t.none : dry === 0 ? t.wet : dry === 1 ? t.oneDay : lastDry ? fill(t.dry, { day: shortDay(lastDry) }) : fill(t.dryAll, { n: days.length })}</p><p className={desk.quiet}>{fill(t.note, { n: support.water })}</p><Link className={s.more} href="/app/farm/weather">{t.more}<ArrowRight size={16} aria-hidden="true" /></Link></Panel>;
}
