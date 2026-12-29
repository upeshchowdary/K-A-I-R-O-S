"use client";
/** Every entry with its proof. A strip of days chooses the dates, a press opens the entry, and a mistake is taken back in the open, never rubbed out. */
import { BadgeCheck, Camera, Download, FileText, HandCoins, Landmark, NotebookPen, PencilLine, Plus, SearchX, TrendingUp, Undo2 } from "lucide-react";
import Link from "@/inside/Link";
import { useRouter, useSearchParams } from "next/navigation";
import { useEffect, useMemo, useRef, useState } from "react";
import { useToday } from "@/grain/app/now";
import { usePageControl } from "@/lib/assistant/store";
import type { LedgerEntry } from "@/lib/demo/types";
import { csvCell, formatMoney } from "@/lib/format";
import { useI18n } from "@/lib/i18n";
import { SEASONS } from "../desk/data";
import { DAY, isoDay, T, TONE } from "../desk/look";
import { Season as Strip } from "../desk/parts";
import { Badge, Button, ButtonLink, desk, Drawer, Empty, Facts, Item, List, Note, PageHead, Panel, Row, say, Search, Select, slide, Tile, useSort } from "../kit";
import { fill, fullDay, rupee, shortDay } from "../words";
import { addBill, settle, useTakeBack } from "./acts";
import { keepBill, MAX_FILE, readBill, TYPES } from "./bills";
import { useBook } from "./data";
import { Photo } from "./Entry";
import { Nav } from "./Nav";
import { useTrade } from "./store";
import { brings, cutOf, inAndOut, isCut, madeAt, own, pickRows, type Show, signed, titleOf } from "./sums";
import s from "./book.module.css";

const SHOWS: Show[] = ["all", "sale", "expense", "nobill", "open", "loan", "plan"];
type Order = "newest" | "oldest" | "largest";
const icon = (e: LedgerEntry) => (e.kind === "sale" ? TrendingUp : e.kind === "expense" ? FileText : e.kind === "subsidy" ? HandCoins : Landmark);
const tint = (e: LedgerEntry) => (e.kind === "expense" || e.kind === "loan-repayment" ? ("amber" as const) : ("blue" as const));

/** What an entry is for, in one or two words. */
function useKind() {
  const { d } = useI18n();
  const names = d.inside.desk.costs.parts, t = d.inside.trade.book.kinds;
  return (e: LedgerEntry) => (e.kind === "expense" ? names[e.category] ?? e.category : t[e.kind]);
}

export function Book() {
  const { d } = useI18n();
  const t = d.inside.trade.book;
  const today = useToday(), query = useSearchParams(), kind = useKind();
  const book = useBook();
  const due = useTrade((x) => x.due);
  const [show, setShow] = useState<Show>(() => SHOWS.find((x) => x === query.get("show")) ?? "all");
  const [q, setQ] = useState(query.get("q") ?? "");
  const [order, setOrder] = useState<Order>("newest");
  const [open, setOpen] = useState<string | null>(query.get("entry"));
  const actual = useMemo(() => book.filter((e) => e.basis === "actual" && e.status !== "reversal"), [book]);
  const first = actual.at(-1)?.date ?? today;
  const all: [number, number] = [T(`${first.slice(0, 7)}-01`), T(today)];
  const [view, setView] = useState<[number, number] | null>(null);
  const [from, to] = view ?? all;
  usePageControl("ledger", (p) => {
    if (typeof p.q === "string") setQ(p.q);
    if (typeof p.kind === "string") setShow(p.kind === "sale" || p.kind === "expense" ? p.kind : p.kind === "all" ? "all" : "loan");
    if (p.basis === "planned" || p.basis === "committed") setShow("plan");
    if (p.sort === "newest" || p.sort === "oldest" || p.sort === "largest") setOrder(p.sort);
  });
  const rows = pickRows(book, due, { show, q, from: isoDay(from), to: isoDay(to), name: kind });
  const sum = inAndOut(rows, due);
  const posted = actual.filter((e) => e.status === "posted" && (e.kind === "sale" || e.kind === "expense")), bare = posted.filter((e) => e.proof !== "verified-receipt").length;
  const one = open ? book.find((e) => e.id === open) ?? null : null;
  const clear = () => { setQ(""); setShow("all"); setView(null); };
  const save = () => {
    const c = t.csv;
    const lines = [[c.day, c.kind, c.for, c.what, c.who, c.much, c.unit, c.amount, c.bill, c.state, c.season, c.from], ...[...book].reverse().map((e) => [e.date, t.kinds[e.kind], kind(e), titleOf(e), e.counterparty?.en ?? "", e.qty ?? "", e.unit ?? "", signed(e) / 100, e.proof === "verified-receipt" ? c.yes : c.no, e.basis !== "actual" ? t.shows.plan : due[e.id] ? t.unpaid : t.states[e.status], SEASONS.find((x) => x.id === e.seasonId)?.name ?? "", own(e.id) || !e.id.startsWith("led-") ? c.mine : c.sample])];
    const a = document.createElement("a");
    a.href = URL.createObjectURL(new Blob([`\ufeff${lines.map((r) => r.map(csvCell).join(",")).join("\r\n")}`], { type: "text/csv;charset=utf-8" }));
    a.download = `kairos-entries-${today}.csv`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
    say(fill(t.savedFile, { n: book.length }));
  };
  return (
    <>
      <Nav of="money" />
      <PageHead title={posted.length ? fill(posted.length === 1 ? (bare ? t.lone : t.loneAll) : bare === 1 ? t.leadOne : bare ? t.lead : t.leadAll, { n: posted.length, m: bare }) : t.empty} note={book.length ? t.note : undefined}>
        {book.length > 0 && <Button icon={Download} onClick={save}>{t.download}</Button>}<ButtonLink look="main" icon={Plus} href="/app/money/entries/new">{t.add}</ButtonLink>
      </PageHead>
      {!book.length ? <Panel id="entries" title={t.shows.all}><Empty icon={NotebookPen} title={t.empty} note={t.start}><ButtonLink look="main" icon={Plus} href="/app/money/entries/new">{t.add}</ButtonLink></Empty></Panel> : <>
      <div className={s.bar}>
        <Search value={q} set={setQ} label={t.search} />
        <Select aria-label={t.show} value={show} onChange={(e) => setShow(e.target.value as Show)}>{SHOWS.map((x) => <option key={x} value={x}>{t.shows[x]}</option>)}</Select>
        <div className={desk.phoneOnly}><Select aria-label={t.order} value={order} onChange={(e) => setOrder(e.target.value as Order)}>{(["newest", "oldest", "largest"] as const).map((x) => <option key={x} value={x}>{t.orders[x]}</option>)}</Select></div>
      </div>
      <Panel id="entries" title={fill(rows.length === 1 ? t.count1 : t.count, { n: rows.length })} note={rows.length ? `${fill(t.sums, { in: rupee(sum.in / 100), out: rupee(sum.out / 100) })}${sum.open ? ` ${fill(t.open, { n: rupee(sum.open / 100) })}` : ""}` : undefined} flush tools={(view || q || show !== "all") && <Button look="plain" onClick={clear}>{t.everything}</Button>}>
        {show !== "plan" && all[1] - all[0] > 20 * DAY && <div className={s.strip}><Strip names={{ box: t.days, from: t.from, to: t.to }} events={actual.filter((e) => e.status === "posted").map((e) => ({ x: T(e.date), amount: e.amount, tone: brings(e.kind) ? TONE.sold : TONE.spent, plan: false }))} from={all[0]} to={all[1]} view={[from, to]} set={(v) => setView(v[0] <= all[0] && v[1] >= all[1] ? null : v)} /><p><span>{shortDay(isoDay(from))}</span><span>{t.drag}</span><span>{shortDay(isoDay(to))}</span></p></div>}
        {!rows.length ? <Empty icon={SearchX} title={t.nothing} note={show === "open" ? t.nothingOpen : t.nothingNote}><Button onClick={clear}>{t.everything}</Button></Empty> : <><Table key={order} rows={rows} order={order} due={due} open={setOpen} /><Days rows={rows} order={order} due={due} open={setOpen} /></>}
      </Panel></>}
      {one && <Detail key={one.id} e={one} book={book} due={due[one.id]} close={() => setOpen(null)} />}
    </>
  );
}

function State({ e, due }: { e: LedgerEntry; due?: string }) {
  const { d } = useI18n();
  const t = d.inside.trade.book;
  if (e.status === "reversed") return <Badge tone="plain">{t.states.reversed}</Badge>;
  if (e.basis !== "actual") return <Badge tone="info">{e.basis === "committed" ? t.promised : t.shows.plan}</Badge>;
  if (due) return <Badge tone="warn">{isCut(e.id) ? t.unpaid : fill(brings(e.kind) ? t.comes : t.toPay, { day: shortDay(due) })}</Badge>;
  return e.proof === "verified-receipt" ? <Badge tone="good"><BadgeCheck size={13} />{t.bill}</Badge> : <Badge tone="plain">{t.noBill}</Badge>;
}

function Table({ rows, order, due, open }: { rows: LedgerEntry[]; order: Order; due: Record<string, string>; open: (id: string) => void }) {
  const { d } = useI18n();
  const t = d.inside.trade.book, kind = useKind();
  const { sorted, th } = useSort(rows, { day: (e) => e.date, what: titleOf, for: kind, bill: (e) => (e.proof === "verified-receipt" ? 1 : 0), amount: (e) => (order === "largest" ? e.amount : signed(e)) }, order === "largest" ? { by: "amount", down: true } : { by: "day", down: order === "newest" });
  return (
    <div className={`${desk.scroll} ${desk.wideOnly}`}><table className={`${desk.table} ${s.table}`}><thead><tr>{th("day", t.cols.day)}{th("what", t.cols.what)}{th("for", t.cols.for)}{th("bill", t.cols.state)}{th("amount", t.cols.amount, true)}</tr></thead>
      <tbody>{sorted.map((e) => (
        <Row key={e.id} {...slide} data-press="" data-gone={e.status === "reversed" || undefined} onClick={() => open(e.id)}>
          <td>{shortDay(e.date)}</td>
          <th scope="row"><span className={desk.who}><Tile icon={icon(e)} tint={tint(e)} /><span><button type="button">{titleOf(e)}</button>{e.counterparty && <small>{e.counterparty.en}</small>}</span></span></th>
          <td>{kind(e)}</td><td><State e={e} due={due[e.id]} /></td>
          <td data-n=""><strong data-in={(brings(e.kind) && e.status === "posted") || undefined}>{brings(e.kind) ? "+" : ""}{formatMoney(signed(e))}</strong></td>
        </Row>))}</tbody></table></div>
  );
}

/** The phone reads the book day by day. Sorted by size, the days give way to one list. */
function Days({ rows, order, due, open }: { rows: LedgerEntry[]; order: Order; due: Record<string, string>; open: (id: string) => void }) {
  const { d } = useI18n();
  const t = d.inside.trade.book, kind = useKind();
  const item = (e: LedgerEntry, day: boolean) => <Item key={e.id} icon={icon(e)} tint={tint(e)} title={<span data-gone={e.status === "reversed" || undefined} className={s.name}>{titleOf(e)}</span>} note={`${day ? `${shortDay(e.date)}, ` : ""}${kind(e)}${e.counterparty ? `, ${e.counterparty.en}` : ""}`} end={<span data-in={(brings(e.kind) && e.status === "posted") || undefined} data-gone={e.status === "reversed" || undefined} className={s.name}>{brings(e.kind) ? "+" : ""}{formatMoney(signed(e))}</span>} endNote={e.status === "reversed" ? t.states.reversed : e.basis !== "actual" ? t.shows.plan : due[e.id] ? t.unpaid : e.proof === "verified-receipt" ? t.bill : t.noBill} onClick={() => open(e.id)} />;
  if (order === "largest") return <div className={desk.phoneOnly}><List>{[...rows].sort((a, b) => b.amount - a.amount).map((e) => item(e, true))}</List></div>;
  const days = new Map<string, LedgerEntry[]>();
  for (const e of [...rows].sort((a, b) => (order === "newest" ? b.date.localeCompare(a.date) : a.date.localeCompare(b.date)))) days.set(e.date, [...(days.get(e.date) ?? []), e]);
  return <div className={desk.phoneOnly}>{[...days].map(([day, these]) => { const m = inAndOut(these), net = m.in - m.out; return <section key={day} className={s.day}><h3><span>{shortDay(day)}</span><span>{net > 0 ? "+" : ""}{formatMoney(net)}</span></h3><List>{these.map((e) => item(e, false))}</List></section>; })}</div>;
}

/** One entry: everything about it, its bill, and what can still be done with it. */
function Detail({ e, book, due, close }: { e: LedgerEntry; book: LedgerEntry[]; due?: string; close: () => void }) {
  const { d } = useI18n();
  const t = d.inside.trade.book, k = t.detail, owed = d.inside.trade.money.owed, kind = useKind(), router = useRouter();
  const takeBack = useTakeBack();
  const [sure, setSure] = useState(false);
  const [photo, setPhoto] = useState<Blob | null>(null);
  const [wrong, setWrong] = useState("");
  const input = useRef<HTMLInputElement>(null);
  const has = e.proof === "verified-receipt";
  useEffect(() => { let on = true; if (has) void readBill(e.id).then((b) => { if (on && b) setPhoto(b); }); return () => { on = false; }; }, [e.id, has]);
  const back = e.reversedBy ? book.find((x) => x.id === e.reversedBy) : undefined;
  const can = e.status === "posted" && e.basis === "actual";
  const cut = book.find((x) => x.id === cutOf(e.id) && x.status === "posted")?.amount ?? 0;
  const undoIt = async (again: boolean) => {
    const bill = again && photo ? await keepBill("draft", photo).then(() => true, () => false) : false; // the paper is still the same
    const r = takeBack(e.id);
    if (!r.ok) return setWrong(k.cannot);
    say(fill(k.taken, { n: formatMoney(e.amount) }), r.undo);
    close();
    if (again) router.push(`/app/money/entries/new?${new URLSearchParams({ kind: e.kind, season: e.seasonId, amount: String(e.amount / 100), desc: titleOf(e), date: e.date, ...(e.kind === "expense" ? { category: e.category } : {}), ...(e.counterparty ? { vendor: e.counterparty.en } : {}), ...(e.qty ? { qty: String(e.qty), unit: e.unit ?? "kg" } : {}), ...(cut ? { cut: String(cut / 100) } : {}), ...(due ? { due } : {}), ...(bill ? { photo: "1", receipt: k.bill } : {}) })}`);
  };
  const pick = async (f?: File) => {
    if (!f) return;
    if (f.size > MAX_FILE || !TYPES.includes(f.type)) return setWrong(d.inside.trade.entry.bill[f.size > MAX_FILE ? "big" : "type"]);
    setWrong("");
    try { const undo = await addBill(e.id, f); setPhoto(f); say(k.billSaid, () => { undo(); setPhoto(null); }); } catch { setWrong(d.inside.trade.entry.failed); }
  };
  const at = madeAt(e.id), trade = e.kind === "sale" || e.kind === "expense";
  const rows: [React.ReactNode, React.ReactNode][] = [
    [k.for, kind(e)], ...(e.counterparty ? [[brings(e.kind) ? k.buyer : k.shop, e.counterparty.en] as [string, string]] : []),
    ...(e.qty ? [[k.much, e.unit === "quintal" ? fill(k.quintal, { q: e.qty, b: Math.round((e.qty * 400) / 3) / 100 }) : `${e.qty} ${e.unit}`] as [string, string]] : []),
    ...(e.qty && e.kind === "sale" && e.unit === "quintal" ? [[k.each, fill(k.bag, { n: rupee((e.amount / 100 / e.qty) * 0.75), q: rupee(e.amount / 100 / e.qty) })] as [string, string]] : []),
    [k.season, SEASONS.find((x) => x.id === e.seasonId)?.name ?? "–"], [k.state, <State key="s" e={e} due={due} />],
    ...(at ? [[k.written, shortDay(isoDay(at))] as [string, string]] : []), ...(back ? [[k.takenOn, shortDay(back.date)] as [string, string]] : []),
  ];
  return (
    <Drawer title={titleOf(e)} note={fullDay(T(e.date))} close={close}>
      <p className={s.amount} data-gone={e.status === "reversed" || undefined}>{brings(e.kind) ? "+" : ""}{formatMoney(signed(e))}</p>
      <Facts rows={rows} />
      {e.basis !== "actual" && <Note>{k.planNote}</Note>}
      {e.status === "reversed" && <Note>{k.takenNote}</Note>}
      {due && can && !isCut(e.id) && <Button className={s.wide} look="main" onClick={() => { say(fill(brings(e.kind) ? owed.cameSaid : owed.paidSaid, { n: formatMoney(e.amount - cut) }), settle(e.id)); close(); }}>{brings(e.kind) ? owed.came : owed.paid}</Button>}
      {can && <><h3>{k.bill}</h3>
        <input ref={input} type="file" className="sr" tabIndex={-1} aria-label={k.addBill} accept={TYPES.join(",")} onChange={(x) => { void pick(x.target.files?.[0]); x.target.value = ""; }} />
        {photo ? <Photo blob={photo} name={k.bill} large /> : <p className={s.told}>{has ? (own(e.id) ? k.noPhoto : k.sampleBill) : k.none}</p>}
        <Button className={s.wide} icon={Camera} onClick={() => input.current?.click()}>{photo ? k.otherBill : k.addBill}</Button></>}
      {wrong && <Note tone="bad">{wrong}</Note>}
      {can && trade && !isCut(e.id) && <><h3>{k.mistake}</h3>
        {!sure ? <><p className={s.told}>{k.mistakeNote}</p><Button className={s.wide} icon={Undo2} onClick={() => setSure(true)}>{k.correct}</Button></>
          : <div className={s.sure}><p>{fill(k.sure, { n: formatMoney(e.amount) })}</p><Button look="main" icon={PencilLine} onClick={() => void undoIt(true)}>{k.again}</Button><Button look="danger" onClick={() => void undoIt(false)}>{k.only}</Button><Button look="plain" onClick={() => setSure(false)}>{k.keep}</Button></div>}</>}
      {isCut(e.id) && <p className={s.told}>{k.cut}</p>}
      {e.basis !== "actual" && trade && <Link className={desk.go} href={`/app/money/entries/new?kind=${e.kind}&season=${e.seasonId}${e.kind === "expense" ? `&category=${e.category}` : ""}`}>{k.done}</Link>}
    </Drawer>
  );
}
