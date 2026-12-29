"use client";
/** Will the money last? The cash of the coming weeks as one line, and a row of days that moves the buyer's payment later and the line with it. */
import { ArrowDownLeft, ArrowUpRight, Calculator, CalendarX, Coins, IndianRupee, Landmark, Store, Wallet } from "lucide-react";
import { useRef, useState } from "react";
import { usePageControl } from "@/lib/assistant/store";
import { formatMoney, parseRupees } from "@/lib/format";
import { own as mineWords } from "@/lib/i18n/own";
import { useI18n } from "@/lib/i18n";
import { dates, DAY, isoDay, short, T, TONE } from "../desk/look";
import { Money } from "../desk/Season";
import { Button, ButtonLink, desk, Drawer, Empty, Field, Input, Item, kit, Legend, Lines, List, PageHead, Panel, say } from "../kit";
import { fill, rupee, shortDay } from "../words";
import { useBook, useCash } from "./data";
import { Nav } from "./Nav";
import { setTrade } from "./store";
import { useOwnFarm } from "../land/own";
import { dayLine, mostLate, type Move, own } from "./sums";
import s from "./cash.module.css";

const MOST = 60;

export function CashFlow() {
  const { d } = useI18n();
  const t = d.inside.trade.cash;
  const [days, setDays] = useState(0);
  const [counting, setCounting] = useState(false);
  const facts = useRef<HTMLDivElement>(null);
  const plain = useCash();
  const sale = plain.steps.filter((p) => p.kind === "sale").reduce<(typeof plain.steps)[number] | null>((a, p) => (a && a.paise >= p.paise ? a : p), null);
  const c = useCash(sale && days ? { id: sale.id, days } : undefined);
  usePageControl("cashflow", (p) => { if (p.scenario === "delayed") setDays(35); if (p.scenario === "planned") setDays(0); if (p.showAssumptions === true) facts.current?.scrollIntoView({ behavior: "smooth", block: "center" }); });
  const guess = useBook().find((e) => e.kind === "sale" && e.basis === "planned");
  const loan = c.steps.find((p) => p.kind === "loan-repayment"), gone = c.steps.find((p) => p.left < 0);
  const safe = sale ? mostLate(plain.inHand, plain.steps, sale.id, MOST) : null;
  const r = (paise: number) => rupee(paise / 100);
  const answer = c.inHand < 0 ? t.over : !c.steps.length ? fill(t.still, { n: r(c.inHand) }) : loan ? (loan.left < 0 ? fill(t.no, { day: shortDay(loan.day), short: r(-loan.left) }) : fill(t.yes, { day: shortDay(loan.day) })) : gone ? fill(t.out, { day: shortDay(gone.day) }) : fill(t.lasts, { n: r(c.low.left) });
  const note = c.inHand < 0 ? fill(t.overNote, { n: r(-c.inHand) }) : !c.steps.length ? undefined : loan ? (loan.left < 0 ? fill(t.noNote, { loan: r(-loan.paise), low: shortDay(gone?.day ?? loan.day) }) : fill(t.yesNote, { left: r(loan.left), low: shortDay(c.low.day), n: r(c.low.left) })) : gone ? fill(t.outNote, { short: r(-gone.left) }) : fill(t.lastsNote, { low: shortDay(c.low.day) });

  // held a few days past the last payment, and never narrower while the slider moves back
  const last = Math.max(...[...plain.steps, ...c.steps].map((p) => T(p.day)), T(c.today)) + 5 * DAY;
  const line = (steps: typeof c.steps) => { const pts = dayLine(c.today, plain.inHand, steps).map((p) => ({ x: T(p.day), y: p.left / 100 })); return [...pts, { x: last, y: pts.at(-1)!.y }]; };
  const now = [{ day: c.today, left: c.inHand }, ...[...new Set(c.steps.map((p) => p.day))].map((day) => ({ day, left: c.steps.findLast((p) => p.day === day)!.left }))];
  const series = [...(days ? [{ id: "before", tone: "#b9c8bf", stairs: true, dash: true, points: line(plain.steps) }] : []), { id: "cash", tone: TONE.cash, stairs: true, area: true, under: TONE.loss, points: line(c.steps) }];
  const what = (day: string) => c.steps.filter((p) => p.day === day).map((p) => `${p.what} ${p.paise > 0 ? "+" : ""}${r(p.paise)}`);
  const words = `${answer} ${note ?? ""}`;
  const chart = (bare: boolean) => (
    <Lines bare={bare} label={words} series={bare ? series.map((q) => ({ ...q, tone: q.id === "cash" ? "#d6f3e1" : "rgb(255 255 255 / .4)", under: "#ff9d7a" })) : series} from={T(c.today)} to={last} ticks={dates(T(c.today), last, shortDay)} format={short} marks={now.map((p) => T(p.day))} zero height={bare ? 190 : 290} right={bare ? 8 : 18}
      tip={bare ? undefined : (i) => <><strong>{r(now[i]!.left)}</strong><p>{shortDay(now[i]!.day)}</p>{what(now[i]!.day).map((x) => <p key={x}>{x}</p>)}</>}
      extra={({ x, y, left }) => {
        const mark = (day: string, v: number, text: string, bad: boolean, up: number) => { const px = x(T(day)), end = px > left + 130; return <g key={text}><circle cx={px} cy={y(v)} r={bare ? 5.5 : 5} fill={bad ? "#e2694a" : bare ? "#ffcf5c" : "#fff"} stroke={bare ? "var(--deep)" : bad ? "#fff" : TONE.cash} strokeWidth="2.5" />{!bare && <text x={end ? px - 10 : px + 10} y={y(v) + up} textAnchor={end ? "end" : "start"} className={s.say}>{text}</text>}</g>; };
        return <>{c.low.left < plain.inHand && (!loan || c.low.day !== loan.day) && mark(c.low.day, c.low.left / 100, fill(t.lowest, { n: r(c.low.left) }), c.low.left < 0, -14)}{loan && mark(loan.day, loan.left / 100, `${t.loan}, ${r(loan.left)}`, loan.left < 0, loan.left < 0 || y(0) - y(loan.left / 100) < 40 ? -14 : 22)}</>;
      }} />
  );
  const slider = (dark: boolean) => sale && <Late days={days} set={setDays} safe={safe} sale={sale} dark={dark} />;
  const hand = <Panel id="hand" title={t.inHand}><p className={s.big}>{r(c.inHand)}</p><p className={s.quiet}>{c.counted ? fill(t.counted, { day: shortDay(isoDay(c.counted)) }) : t.sampleCount}</p><Button className={s.count} icon={Coins} onClick={() => setCounting(true)}>{c.counted ? t.countAgain : t.count}</Button></Panel>;
  const state = (m: Move) => (own(m.id) ? t.mine : m.basis === "committed" ? t.promised : t.planned);
  /** What is left after it is said only when the cash has been counted. */
  const row = (p: (typeof c.steps)[number], left: boolean) => <Item key={p.id} icon={p.kind === "loan-repayment" ? Landmark : p.paise > 0 ? ArrowDownLeft : ArrowUpRight} tint={left && p.left < 0 ? "red" : p.paise > 0 ? "blue" : "amber"} title={p.what} note={`${shortDay(p.day)}, ${p.id === sale?.id && days ? fill(t.moved, { day: shortDay(sale.day) }) : state(p).toLowerCase()}`} end={`${p.paise > 0 ? "+" : ""}${r(p.paise)}`} endNote={left && <span className={s.left} data-bad={p.left < 0 || undefined}>{fill(t.left, { n: r(p.left) })}</span>} href={`/app/money/ledger?entry=${p.id}`} />;
  return (
    <>
      <Nav of="money" />
      <PageHead title={c.unknown ? mineWords.cash.lead : answer} note={c.unknown ? mineWords.cash.leadNote : note}>{c.unknown && <Button look="main" icon={Coins} onClick={() => setCounting(true)}>{mineWords.cash.count}</Button>}</PageHead>
      {c.steps.length === 0 ? <div className={kit.grid}><Panel id="none" title={t.chart} className={c.unknown ? desk.w12 : desk.w8}><Empty icon={CalendarX} title={t.nothing} note={t.nothingNote}><ButtonLink look="main" href="/app/money/entries/new?kind=sale">{d.inside.trade.money.sale}</ButtonLink></Empty></Panel>{!c.unknown && <div className={desk.w4}>{hand}</div>}</div>
        : c.unknown ? <Panel id="list" title={t.list} note={mineWords.cash.coming} flush><List label={t.list}>{c.steps.map((p) => row(p, false))}</List></Panel> : <>
        <section className={desk.hero} aria-label={t.chart}>
          <div className={desk.heroTop}><h2>{loan ? fill(t.after, { day: shortDay(loan.day) }) : t.lowestDay}</h2></div>
          <strong className={desk.huge}><Money value={(loan?.left ?? c.low.left) / 100} /></strong>
          {chart(true)}{slider(true)}
        </section>
        <div className={kit.grid}>
          <Panel id="days" title={t.chart} note={t.chartNote} className={`${desk.w8} ${desk.wideOnly}`} table={{ head: t.chartTable, rows: c.steps.map((p) => [shortDay(p.day), p.what, r(p.paise), r(p.left)]) }}>
            {chart(false)}
            <Legend items={[{ name: t.line, tone: TONE.cash }, ...(days ? [{ name: t.onTime, tone: "#93a89b", kind: "dash" as const }] : [])]} />
            {slider(false)}
          </Panel>
          <div className={`${desk.w4} ${kit.stack}`}>
            {hand}
            <div ref={facts}><Panel id="facts" title={t.facts.title}><ul className={s.facts}>{guess?.qty && <li>{fill(t.facts.sale, { q: guess.qty.toLocaleString("en-IN"), price: r(guess.amount / guess.qty) })}</li>}<li>{t.facts.help}</li><li>{t.facts.late}</li><li>{t.facts.first}</li></ul></Panel></div>
            <div className={s.links}><ButtonLink icon={Store} href="/app/markets/harvest">{t.sell}</ButtonLink><ButtonLink icon={Calculator} href="/app/farm/scenarios">{t.plans}</ButtonLink></div>
          </div>
          <Panel id="list" title={t.list} note={t.listNote} className={desk.w12} flush>
            <List label={t.list}>
              <Item icon={Wallet} tint="green" title={t.start} note={shortDay(c.today)} end={r(c.inHand)} />
              {c.steps.map((p) => row(p, true))}
            </List>
          </Panel>
        </div>
      </>}
      {counting && <Count now={c.inHand} counted={c.counted !== null} close={() => setCounting(false)} />}
    </>
  );
}

/** A row of days, one line each. Green lines are days the farm can wait, red ones are days it cannot. */
function Late({ days, set, safe, sale, dark }: { days: number; set: (n: number) => void; safe: number | null; sale: Move; dark: boolean }) {
  const { d } = useI18n();
  const t = d.inside.trade.cash;
  const on = shortDay(isoDay(T(sale.day) + days * DAY)), text = fill(days === 0 ? t.lateNone : days === 1 ? t.lateOne : t.lateDays, { n: days, day: on });
  return (
    <div className={s.late} data-dark={dark || undefined}>
      <p><strong>{t.late}</strong><b data-bad={(safe === null || days > safe) || undefined}>{text}</b></p>
      <small>{fill(t.lateOf, { what: sale.what, n: rupee(sale.paise / 100), day: shortDay(sale.day) })}</small>
      <div className={s.slide}>
        <span aria-hidden="true">{Array.from({ length: MOST + 1 }, (_, i) => <i key={i} data-on={i <= days || undefined} data-bad={(safe === null || i > safe) || undefined} />)}</span>
        <input type="range" min={0} max={MOST} value={days} aria-label={t.late} aria-valuetext={text} onChange={(e) => { set(Number(e.target.value)); navigator.vibrate?.(3); }} />
        <u aria-hidden="true" style={{ left: `calc(${(days / MOST) * 100}% + ${(0.5 - days / MOST) * 1.5}rem)` }} />
      </div>
      <div className={s.under}><span className={s.quick}>{t.quick.map((x) => <button key={x.days} type="button" aria-pressed={days === x.days} onClick={() => set(x.days)}>{x.name}</button>)}</span><small>{t.eachDay}</small></div>
      <p className={s.safe} data-bad={safe === null || days > safe || undefined}>{safe === null ? t.unsafe : safe >= MOST ? fill(t.always, { n: MOST }) : fill(t.safe, { n: safe })}</p>
    </div>
  );
}

function Count({ now, counted, close }: { now: number; counted: boolean; close: () => void }) {
  const { d } = useI18n();
  const t = d.inside.trade.cash.drawer, farm = useOwnFarm();
  const [v, setV] = useState(""), [bad, setBad] = useState(false);
  const save = () => {
    const paise = parseRupees(v);
    if (paise === null) return setBad(true);
    setTrade((o) => { const old = o.count; say(fill(t.said, { n: formatMoney(paise) }), () => setTrade({ count: old })); return { count: { paise, at: Date.now() } }; });
    close();
  };
  return (
    <Drawer low title={t.title} note={t.note} close={close}>
      <form className={kit.form} onSubmit={(e) => { e.preventDefault(); save(); }}>
        <Field label={t.field} hint={t.why} error={bad ? t.err : undefined}>{(a) => <Input {...a} autoFocus before="₹" inputMode="decimal" value={v} placeholder={String(Math.round(now / 100))} onChange={(e) => { setV(e.target.value.replace(/[^\d.,]/g, "").slice(0, 12)); setBad(false); }} />}</Field>
        <Button type="submit" big look="main" icon={IndianRupee}>{t.save}</Button>
        {counted && !farm && <Button look="plain" onClick={() => { setTrade({ count: null }); close(); }}>{t.sample}</Button>}
      </form>
    </Drawer>
  );
}
