"use client";
/** Is this season making money? The season as a field of lines, what is still owed either way, and the latest entries. */
import { ArrowRight, ArrowUpRight, ChevronDown, FileText, HandCoins, Landmark, Minus, NotebookPen, PackageOpen, Plus, ReceiptText, TrendingUp, Wallet } from "lucide-react";
import { AnimatePresence, motion } from "motion/react";
import Link from "@/inside/Link";
import { useState } from "react";
import { useToday } from "@/grain/app/now";
import { usePageControl } from "@/lib/assistant/store";
import { own as mineWords } from "@/lib/i18n/own";
import { formatMoney } from "@/lib/format";
import { useI18n } from "@/lib/i18n";
import { SEASONS, useBooks, type SeasonId } from "../desk/data";
import { TONE } from "../desk/look";
import { Badge, Button, ButtonLink, desk, Empty, Facts, Item, kit, Lined, List, Note, PageHead, Panel, say, Spark, Tabs, Tile } from "../kit";
import { fill, rupee, shortDay } from "../words";
import { BookAsk, BookMark } from "../help/Book";
import { useOwnFarm } from "../land/own";
import { settle } from "./acts";
import { isSeason, useBook, useCash, useOwed, type Owed } from "./data";
import { LineField, type Plot } from "./LineField";
import { Nav } from "./Nav";
import { useTrade } from "./store";
import { lastSeason, lineWorth, netOf, paidBack, signed, titleOf } from "./sums";
import s from "./trade.module.css";

const R = (paise: number) => paise / 100;

export function Money() {
  const { d } = useI18n();
  const t = d.inside.trade.money;
  const [chosen, setSeason] = useState<SeasonId | null>(null), own = useOwnFarm();
  const [mode, setMode] = useState<"now" | "end">("now");
  const book = useBook(), last = lastSeason(book, own), season = chosen ?? (isSeason(last) ? last : "ssn-kharif-2026"), b = useBooks(season), due = useTrade((x) => x.due);
  // a sale on credit counts in the season, but nobody should think the money is in the house
  const away = book.reduce((a, e) => (e.seasonId === season && e.kind === "sale" && e.status === "posted" && due[e.id] ? a + netOf(e, book) : a), 0);
  usePageControl("money", (p) => { if (isSeason(p.seasonId)) setSeason(p.seasonId); if (typeof p.basis === "string") setMode(p.basis === "actual" ? "now" : "end"); });
  const seasons = (name: string) => <Tabs name={name} on={season} set={setSeason} items={SEASONS.map((x) => ({ id: x.id, label: x.name }))} />;
  const answer = !b.sold && !b.spent ? t.none : !b.sold ? fill(t.unsold, { n: rupee(b.spent) }) : b.now >= 0 ? fill(t.yes, { n: rupee(b.now) }) : fill(t.no, { n: rupee(-b.now) });
  return (
    <>
      <div className={s.top}><Nav of="money" /><span className={desk.wideOnly}>{seasons("season")}</span></div>
      <PageHead title={answer} note={!b.sold && b.spent ? t.unsoldNote : b.sold ? `${fill(b.loan ? t.sumLoan : t.sum, { sold: rupee(b.sold), spent: rupee(b.spent), loan: rupee(b.loan?.amount ?? 0) })}${away > 0 ? ` ${fill(t.pending, { n: rupee(R(away)) })}` : ""}` : t.noneNote}>
        <BookMark />
        <ButtonLink href={`/app/money/entries/new?kind=expense&season=${season}`} icon={Minus}>{t.cost}</ButtonLink>
        <ButtonLink href={`/app/money/entries/new?kind=sale&season=${season}`} look="main" icon={Plus}>{t.sale}</ButtonLink>
      </PageHead>
      <BookAsk />
      <div className={`${desk.phoneOnly} ${s.seasons}`}>{seasons(t.season)}</div>
      <div className={kit.grid}>
        <Where key={season} season={season} mode={mode} setMode={setMode} />
        <div className={`${desk.w7} ${kit.stack}`}><Owing /><Latest season={season} /></div>
        <div className={`${desk.w5} ${kit.stack}`}><Cash /><Bills season={season} /><Loan /></div>
      </div>
    </>
  );
}

function Where({ season, mode, setMode }: { season: SeasonId; mode: "now" | "end"; setMode: (m: "now" | "end") => void }) {
  const { d } = useI18n();
  const t = d.inside.trade.money, names = d.inside.desk.costs.parts;
  const b = useBooks(season);
  const book = useBook();
  const [on, setOn] = useState<string | null>(null);
  const all = mode === "end";
  const sold = b.sold + (all ? b.planSold : 0), parts = b.parts.map((p) => ({ id: p.id, value: p.spent + (all ? p.planned : 0), sure: p.spent })).filter((p) => p.value > 0);
  const spent = parts.reduce((a, p) => a + p.value, 0), left = sold - spent;
  const unit = lineWorth(Math.max(b.sold + b.planSold, b.spent + b.planSpent));
  const plots: Plot[] = paidBack(parts, sold).map((p) => ({ ...p, name: t.short[p.id] ?? p.id }));
  if (left > 0) plots.push({ id: "kept", name: t.short.kept!, value: left, sure: Math.max(0, b.now), look: "kept" });
  if (!b.sold && !b.spent && !b.planSold && !b.planSpent) return null; // the head of the page has said it, with both buttons
  const name = (id: string) => (id === "kept" ? t.kept : names[id] ?? id);
  const worth = (id: string) => (id === "kept" ? left : parts.find((p) => p.id === id)?.value ?? 0);
  const rows = [...parts.map((p) => ({ id: p.id, value: p.value })), { id: "kept", value: left }];
  const behind = (id: string) => book.filter((e) => e.seasonId === season && e.status === "posted" && (all || e.basis === "actual") && (id === "kept" ? e.kind === "sale" : e.kind === "expense" && e.category === id));
  return (
    <Panel id="where" title={sold > 0 ? t.where.title : t.where.spentTitle} className={desk.w12} note={sold > 0 ? fill(left >= 0 ? t.where.lead : t.where.loss, { n: Math.round((Math.abs(left) / sold) * 100), end: all ? t.where.then : "" }) : spent > 0 ? t.where.unsold : undefined}
      tools={<Tabs name={t.where.title} on={mode} set={setMode} items={(["now", "end"] as const).map((id) => ({ id, label: t.where.modes[id] }))} />}>
      {!plots.length ? <Empty icon={NotebookPen} title={t.none} note={t.noneNote}><ButtonLink href="/app/money/entries/new?kind=expense" look="main" icon={Plus}>{t.cost}</ButtonLink></Empty> : (
        <div className={s.where}>
          <div>
            <LineField plots={plots} unit={unit} on={on} set={setOn} tip={(id) => <><strong>{rupee(worth(id))}</strong><p>{name(id)}</p></>} label={rows.map((r) => `${name(r.id)} ${rupee(r.value)}`).join(", ")} />
            <ul className={`${desk.legend} ${s.keys}`}><li><i data-kind="box" style={{ "--tone": TONE.spent } as React.CSSProperties} />{t.where.gone}</li>{left > 0 && <li><i data-kind="box" style={{ "--tone": TONE.profit } as React.CSSProperties} />{t.where.stays}</li>}{all && b.planSold + b.planSpent > 0 && <li><i data-kind="box" style={{ "--tone": b.planSold ? "#a3d0b7" : "#f0c78f" } as React.CSSProperties} />{t.where.planned}</li>}{sold > 0 && left < 0 && <li><i data-kind="box" style={{ "--tone": "#efc78e" } as React.CSSProperties} />{t.where.short}</li>}<li className={desk.unit}>{fill(t.where.unit, { n: rupee(unit) })}</li></ul>
          </div>
          <div>
            <p className={s.total}><span>{all && b.planSold ? t.where.soldAll : t.where.sold}</span><strong>{rupee(sold)}</strong></p>
            <ul className={s.parts}>{rows.map((r) => (
              <li key={r.id} data-on={on === r.id || undefined} data-kept={r.id === "kept" || undefined}>
                <button type="button" aria-expanded={on === r.id} onClick={() => setOn(on === r.id ? null : r.id)}><i aria-hidden="true" data-loss={r.id === "kept" && r.value < 0 ? "" : undefined} /><span>{r.id === "kept" && r.value < 0 ? t.where.lack : name(r.id)}</span><strong>{r.id === "kept" ? rupee(r.value) : rupee(-r.value)}</strong><ChevronDown size={16} aria-hidden="true" /></button>
                <AnimatePresence initial={false}>{on === r.id && <motion.ul className={s.behind} initial={{ height: 0, opacity: 0 }} animate={{ height: "auto", opacity: 1 }} exit={{ height: 0, opacity: 0 }} transition={{ duration: 0.28, ease: [0.22, 1, 0.36, 1] }}>
                  {behind(r.id).map((e) => <li key={e.id}><Link href={`/app/money/ledger?entry=${e.id}`}><span>{titleOf(e)}<small>{shortDay(e.date)}{e.basis !== "actual" ? `, ${t.where.planned.toLowerCase()}` : e.proof === "verified-receipt" ? `, ${t.bill}` : `, ${t.noBill}`}</small></span><b>{rupee(R(e.amount))}</b></Link></li>)}
                  {!behind(r.id).length && <li className={s.nothing}>{t.where.unsold}</li>}
                </motion.ul>}</AnimatePresence>
              </li>))}</ul>
          </div>
        </div>
      )}
    </Panel>
  );
}

const SIGN = { loan: { icon: Landmark, tint: "blue" }, order: { icon: PackageOpen, tint: "amber" }, bill: { icon: ReceiptText, tint: "amber" }, buyer: { icon: TrendingUp, tint: "blue" }, help: { icon: HandCoins, tint: "plain" } } as const;
export const when = (o: { day: string; days: number }, t: { late: string; today: string; soon: string; one: string }) => fill(o.days < 0 ? t.late : o.days === 0 ? t.today : o.days === 1 ? t.one : t.soon, { day: shortDay(o.day), n: Math.abs(o.days) });

function Owing() {
  const { d } = useI18n();
  const t = d.inside.trade.money.owed;
  const owed = useOwed();
  const cash = useCash();
  const covered = (id: string) => (cash.steps.find((p) => p.id === id)?.left ?? 0) >= 0;
  const done = (o: Owed) => say(fill(o.out ? t.paidSaid : t.cameSaid, { n: rupee(R(o.paise)) }), settle(o.id));
  const out = owed.filter((o) => o.out), come = owed.filter((o) => !o.out);
  // help that was only applied for is shown, and counted nowhere
  const sum = (rows: Owed[]) => rows.reduce((a, o) => (o.kind === "help" ? a : a + o.paise), 0), pay = sum(out), get = sum(come);
  const row = (o: Owed) => {
    const g = SIGN[o.kind], mine = o.kind === "bill" || o.kind === "buyer";
    return <li key={o.id} className={s.owe}><Tile icon={g.icon} tint={g.tint} /><span><strong>{o.what}</strong><small data-late={o.days < 0 || undefined}>{o.kind === "help" ? t.help : when(o, t)}{o.who && `, ${o.who}`}</small></span><b>{rupee(R(o.paise))}{o.kind === "loan" && <Badge tone={covered(o.id) ? "good" : "bad"}>{covered(o.id) ? t.covered : t.uncovered}</Badge>}</b>{mine && <Button onClick={() => done(o)}>{o.out ? t.paid : t.came}</Button>}</li>;
  };
  return (
    <Panel id="owed" title={t.title} note={fill(pay && get ? t.lead : pay ? t.leadOut : get ? t.leadCome : t.none, { out: rupee(R(pay)), come: rupee(R(get)) })} flush>
      {out.length > 0 && <><h3 className={s.group}>{t.out}<span>{rupee(R(pay))}</span></h3><ul>{out.map(row)}</ul></>}
      {come.length > 0 && <><h3 className={s.group}>{t.come}{get > 0 && <span>{rupee(R(get))}</span>}</h3><ul>{come.map(row)}</ul></>}
      <Link className={s.foot} href="/app/money/cashflow">{t.more}<ArrowRight size={16} aria-hidden="true" /></Link>
    </Panel>
  );
}

function Cash() {
  const { d } = useI18n();
  const t = d.inside.trade.money.cash;
  const c = useCash();
  if (c.unknown) return <Panel id="cash" title={t.title} note={mineWords.cash.note}><p className={s.quiet}>{mineWords.cash.none}</p><Link className={s.more} href="/app/money/cashflow">{mineWords.cash.count}<ArrowRight size={16} aria-hidden="true" /></Link></Panel>;
  return (
    <Panel id="cash" title={t.title}>
      <div className={s.cash}><strong>{rupee(R(c.inHand))}</strong><Spark values={[c.inHand, ...c.steps.map((p) => p.left)]} stairs w={150} h={44} tone={TONE.cash} /></div>
      <p className={s.quiet}>{c.inHand < 0 ? t.over : c.low.left < c.inHand ? fill(c.steps.at(-1)!.left > c.low.left ? t.low : t.falls, { n: rupee(R(c.low.left)), day: shortDay(c.low.day) }) : t.up}</p>
      <Link className={s.more} href="/app/money/cashflow">{t.more}<ArrowRight size={16} aria-hidden="true" /></Link>
    </Panel>
  );
}

function Bills({ season }: { season: SeasonId }) {
  const { d } = useI18n();
  const t = d.inside.trade.money.bills;
  const b = useBooks(season);
  if (!b.bills.all) return null;
  const miss = b.bills.all - b.bills.have;
  return (
    <Panel id="bills" title={t.title} note={miss ? fill(b.bills.all === 1 ? t.lone : miss === 1 ? t.one : t.lead, { n: miss, all: b.bills.all }) : t.all}>
      <span className={s.lines} style={{ maxWidth: `${b.bills.all * 1.05}rem` }}><Lined n={b.bills.all} size="l" fills={[{ from: 0, to: b.bills.have, tone: TONE.profit }, { from: b.bills.have, to: b.bills.all, tone: "#f3d3a4" }]} /></span>
      {miss > 0 && <Link className={s.more} href="/app/money/ledger?show=nobill">{t.more}<ArrowRight size={16} aria-hidden="true" /></Link>}
    </Panel>
  );
}

function Latest({ season }: { season: SeasonId }) {
  const { d } = useI18n();
  const t = d.inside.trade.money.latest, names = d.inside.desk.costs.parts;
  const due = useOwed();
  const rows = useBook().filter((e) => e.seasonId === season && e.basis === "actual" && e.status === "posted" && (e.kind === "sale" || e.kind === "expense")).slice(0, 5);
  if (!rows.length) return null;
  return (
    <Panel id="latest" title={t.title} flush tools={<ButtonLink look="plain" href="/app/money/ledger">{t.more}</ButtonLink>}>
      <List>{rows.map((e) => { const open = due.find((o) => o.id === e.id); return <Item key={e.id} icon={e.kind === "sale" ? TrendingUp : FileText} tint={e.kind === "sale" ? "blue" : "amber"} title={titleOf(e)} note={`${shortDay(e.date)}, ${e.kind === "sale" ? t.sale : names[e.category] ?? e.category}`} end={`${e.kind === "sale" ? "+" : ""}${formatMoney(signed(e))}`} endNote={open ? t.unpaid : e.proof === "verified-receipt" ? t.bill : t.noBill} href={`/app/money/ledger?entry=${e.id}`} />; })}</List>
    </Panel>
  );
}

function Loan() {
  const { d } = useI18n();
  const t = d.inside.trade.money.loan;
  const today = useToday();
  const book = useBook();
  const got = book.filter((e) => e.kind === "loan-receipt" && e.status === "posted"), back = book.filter((e) => e.kind === "loan-repayment" && e.status === "posted"), interest = book.filter((e) => e.kind === "expense" && e.category === "interest" && e.basis === "actual" && e.status === "posted");
  if (!got.length && !back.length) return null;
  const sum = (rows: typeof book) => R(rows.reduce((a, e) => a + e.amount, 0)), next = back.filter((e) => e.date >= today).at(-1);
  return (
    <Panel id="loan" title={t.title}>
      <Facts rows={[...got.map((e) => [fill(t.got, { day: shortDay(e.date) }), rupee(R(e.amount))] as [string, string]), [t.interest, rupee(sum(interest))], ...(next ? [[fill(t.back, { day: shortDay(next.date) }), rupee(R(next.amount))] as [string, string]] : [])]} />
      <Note icon={Wallet}>{t.apart}</Note>
      <Link className={s.more} href="/app/money/cashflow">{t.can}<ArrowUpRight size={16} aria-hidden="true" /></Link>
    </Panel>
  );
}
