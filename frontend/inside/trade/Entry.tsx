"use client";
/** Writing down a cost or a sale. One short form with a bill beside it that writes itself; then the same bill once more to check, then it is saved. */
import { ArrowLeft, ArrowRight, Banknote, Camera, Check, CircleCheck, Droplets, Ellipsis, FileText, Landmark, Plus, RotateCcw, Scale, Sprout, Tractor, TriangleAlert, Truck, Users, X } from "lucide-react";
import { motion } from "motion/react";
import { useSearchParams } from "next/navigation";
import { useEffect, useMemo, useRef, useState } from "react";
import { addDays, dayIN, useToday } from "@/grain/app/now";
import { usePageControl } from "@/lib/assistant/store";
import { COST_CATEGORIES } from "@/lib/demo/money";
import type { LedgerEntry } from "@/lib/demo/types";
import { formatMoney, parseRupees } from "@/lib/format";
import { useI18n } from "@/lib/i18n";
import { useDemo, useHydrated } from "@/lib/store";
import { SEASONS, support, useBooks } from "../desk/data";
import { TONE } from "../desk/look";
import { Button, ButtonLink, Choice, desk, Field, Ghost, Input, kit, Lined, Note, PageHead, Panel, say, Select, Steps, Tabs, Tick, Tile } from "../kit";
import { fill, fullDay, rupee, shortDay } from "../words";
import { OWN } from "../land/own";
import { writeDown } from "./acts";
import { dropBill, keepBill, MAX_FILE, readBill, smaller, TYPES } from "./bills";
import { isSeason, useBook } from "./data";
import { setTrade, useTrade, type Draft, type Unit } from "./store";
import { asTyped, cutOf, fits, hundredths, inWords, lastSeason, newId, quintals, saleSum, titleOf } from "./sums";
import s from "./entry.module.css";

const ICON = { inputs: Sprout, labour: Users, irrigation: Droplets, transport: Truck, interest: Landmark, harvest: Tractor, other: Ellipsis } as const;
const MEASURES = ["kg", "g", "L", "bag", "day", "quintal"];
const noon = (day: string) => Date.parse(`${day}T06:00:00+05:30`);
const isDay = (x: string) => /^\d{4}-\d{2}-\d{2}$/.test(x) && !Number.isNaN(Date.parse(x)) && addDays(x, 0) === x; // no 30 February
const clean = (x: string) => x.replace(/[^\d.,]/g, "").slice(0, 12);

/** What the form opens with: the address first, then what another page prepared, then what was left unfinished here. */
function begin(q: URLSearchParams, today: string): { v: Draft; found: number | null; photo?: boolean } {
  const given = useDemo.getState().draftEntry, kept = useTrade.getState().draft;
  const asked = ["kind", "amount", "desc", "receipt", "vendor", "category", "qty", "date"].some((k) => q.has(k));
  const last = lastSeason(useDemo.getState().ledger.filter((e) => isSeason(e.seasonId)), useDemo.getState().farmId === OWN.farmId);
  const empty: Draft = { kind: "expense", season: isSeason(last) ? last : "ssn-kharif-2026", category: "inputs", what: "", who: "", date: today, amount: "", qty: "", unit: "bag", price: "", per: "bag", cut: "", much: "", measure: "kg", later: false, due: "", bill: "", at: 0 };
  const from = (o: { kind?: string | null; category?: string | null; amount?: string | null; vendor?: string | null; date?: string | null; note?: string | null; bill?: string | null }): Draft => {
    const kind = o.kind === "sale" ? "sale" : "expense";
    return { ...empty, kind, category: kind === "expense" && COST_CATEGORIES.some((c) => c === o.category) ? o.category! : "inputs", what: (o.note ?? "").slice(0, 140), who: (o.vendor ?? "").slice(0, 80), date: o.date && isDay(o.date) ? o.date : today, amount: kind === "expense" ? clean(o.amount ?? "") : "", price: kind === "sale" ? clean(o.amount ?? "") : "", per: kind === "sale" && o.amount ? "all" : "bag", bill: (o.bill ?? "").slice(0, 80) };
  };
  const season = isSeason(q.get("season")) ? { season: q.get("season")! } : {};
  // the page was read again in the middle: what was typed since counts, not what the address says
  if (asked && kept?.from === q.toString()) return { v: { ...empty, ...kept }, found: kept.at };
  // "?kind=sale" alone is the Add menu; an unfinished entry of that kind is worth more than an empty form
  if (asked && !(q.has("kind") && !["amount", "desc", "receipt", "vendor", "category", "qty", "date"].some((k) => q.has(k)) && kept && kept.kind === (q.get("kind") === "sale" ? "sale" : "expense"))) {
    const v = from({ kind: q.get("kind"), category: q.get("category"), amount: q.get("amount"), vendor: q.get("vendor"), date: q.get("date"), note: q.get("desc"), bill: q.get("receipt") }), qty = clean(q.get("qty") ?? ""), unit = q.get("unit") ?? "";
    // an entry that is being put right brings along what the buyer cut, the day it is due and its bill
    const due = q.get("due") ?? "", rest = { cut: v.kind === "sale" ? clean(q.get("cut") ?? "") : "", ...(isDay(due) ? { later: true, due } : {}) }, photo = q.get("photo") === "1";
    if (!qty) return { v: { ...v, ...season, ...rest }, found: null, photo };
    return { photo, v: { ...v, ...season, ...rest, ...(v.kind === "sale" ? (unit === "bag" ? { qty, unit: "bag" as Unit } : asTyped(Number(qty) / (unit === "kg" ? 100 : 1))) : { much: qty, measure: MEASURES.includes(unit) ? unit : "kg" }) }, found: null };
  }
  if (given) return { v: { ...from({ ...given, bill: given.proofFile }), ...season }, found: null };
  return kept ? { v: { ...empty, ...kept }, found: kept.at } : { v: { ...empty, ...season }, found: null };
}

export function Entry() {
  const ready = useHydrated(), asked = useSearchParams().toString();
  const { d } = useI18n();
  return ready ? <Form key={asked /* "I sold something", chosen while a cost is open, opens the sale */} /> : <><PageHead title={d.inside.trade.entry.titles.expense} back={{ href: "/app/money", label: d.inside.trade.entry.back }} /><Ghost h="32rem" /></>;
}

function Form() {
  const { d } = useI18n();
  const t = d.inside.trade.entry;
  const today = useToday(), query = useSearchParams();
  // the page may have been made ahead, days ago; what is kept in the form starts from this device's own day
  const [start] = useState(() => begin(new URLSearchParams(query.toString()), dayIN(Date.now())));
  const [v, setV] = useState(start.v);
  const [found, setFound] = useState(start.found);
  const [step, setStep] = useState<"write" | "check" | "done">("write");
  const [wrong, setWrong] = useState<Partial<Record<"amount" | "qty" | "price" | "date" | "due" | "cut" | "much", string>>>({});
  const [file, setFile] = useState<Blob | null>(null);
  const [fileNote, setFileNote] = useState("");
  const [again, setAgain] = useState(false);
  const [plan, setPlan] = useState<string | null>(null);
  const [stamp, setStamp] = useState(0);
  const [busy, setBusy] = useState(false);
  const form = useRef<HTMLFormElement>(null), head = useRef<HTMLDivElement>(null);
  const book = useBook();
  const set = (p: Partial<Draft>) => { setV((o) => ({ ...o, ...p })); setWrong((o) => { const n = { ...o }; for (const k of Object.keys(p)) delete n[k as keyof typeof n]; return n; }); };

  // what another page prepared is now in this form
  useEffect(() => { if (useDemo.getState().draftEntry) useDemo.getState().set("draftEntry", null); }, []);
  useEffect(() => { if (start.v.bill && (start.found || start.photo)) void readBill("draft").then((b) => b && setFile(b)); }, [start]);
  const touched = !!(v.amount || v.price || v.qty || v.what || v.who || v.bill || v.cut);
  useEffect(() => { if (step === "done") return; const k = setTimeout(() => setTrade({ draft: touched ? { ...v, from: query.toString(), at: Date.now() } : null }), 350); return () => clearTimeout(k); }, [v, touched, step, query]);
  usePageControl("entry_new", (p) => {
    const kind = p.kind === "sale" || p.kind === "expense" ? p.kind : v.kind, amount = p.amount !== undefined && p.amount !== null ? clean(String(p.amount)) : null;
    set({ kind, ...(typeof p.category === "string" && COST_CATEGORIES.some((c) => c === p.category) ? { category: p.category } : {}), ...(amount !== null ? (kind === "sale" ? { price: amount, per: "all" as const } : { amount }) : {}), ...(typeof p.vendor === "string" ? { who: p.vendor.slice(0, 80) } : {}), ...(typeof p.date === "string" && isDay(p.date) ? { date: p.date } : {}), ...(typeof p.note === "string" ? { what: p.note.slice(0, 140) } : {}) });
    setStep("write");
    useDemo.getState().set("draftEntry", null);
  });

  const sale = v.kind === "sale";
  const sum = useMemo(() => { const q = hundredths(v.qty), p = parseRupees(v.price); return q && p && fits(q, p, v.per) ? saleSum(q, v.unit, p, v.per) : null; }, [v.qty, v.price, v.unit, v.per]);
  const amount = sale ? sum?.gross ?? null : parseRupees(v.amount), cut = sale && v.cut ? parseRupees(v.cut) ?? 0 : 0;
  const name = v.what.trim() || (sale ? t.paddy : d.inside.desk.costs.parts[v.category] ?? v.category);
  const double = amount !== null ? book.find((e) => e.kind === v.kind && e.status === "posted" && e.basis === "actual" && e.date === v.date && e.amount === amount) : undefined;
  const plans = book.filter((e) => e.kind === v.kind && e.basis !== "actual" && e.seasonId === v.season && (sale || e.category === v.category));

  const check = () => {
    const e: typeof wrong = {};
    if (sale) { const q = hundredths(v.qty), p = parseRupees(v.price); if (!q) e.qty = t.err.qty; if (!p) e.price = t.err.price; else if (q && !fits(q, p, v.per)) e.price = t.err.big; else if (q && !amount) e.price = t.err.small; if (v.cut && (parseRupees(v.cut) === null || (amount !== null && cut >= amount))) e.cut = t.err.cut; } else { if (!amount) e.amount = t.err.amount; if (v.much && hundredths(v.much) === null) e.much = t.err.qty; }
    if (!isDay(v.date)) e.date = t.err.date; else if (v.date > today) e.date = t.err.future; else if (v.date < addDays(today, -730)) e.date = t.err.old;
    if (v.later && (!isDay(v.due) || v.due < v.date)) e.due = t.err.due; else if (v.later && v.due > addDays(today, 730)) e.due = t.err.old;
    setWrong(e);
    if (Object.keys(e).length) { requestAnimationFrame(() => form.current?.querySelector<HTMLElement>("[aria-invalid]")?.focus()); return; }
    setStamp(Date.now()); setAgain(false); setPlan(null); setStep("check");
    requestAnimationFrame(() => { scrollTo({ top: 0, behavior: "smooth" }); head.current?.focus({ preventScroll: true }); });
  };
  const save = async () => {
    if (busy || !amount || (double && !again)) return;
    setBusy(true);
    const id = newId(stamp), base = { seasonId: v.season, date: v.date, basis: "actual" as const, status: "posted" as const, proof: v.bill ? ("verified-receipt" as const) : ("reported" as const), counterparty: v.who.trim() ? { en: v.who.trim() } : undefined };
    const much = hundredths(v.much);
    const main: LedgerEntry = sale ? { ...base, id, kind: "sale", category: "sale", amount, qty: quintals(hundredths(v.qty)!, v.unit), unit: "quintal", description: { en: name } } : { ...base, id, kind: "expense", category: v.category, amount, qty: much ? much / 100 : undefined, unit: much ? v.measure : undefined, description: { en: name } };
    const rows = cut ? [main, { ...base, id: cutOf(id), kind: "expense" as const, category: "other", amount: cut, description: { en: fill(t.cutName, { what: name }) } }] : [main];
    try {
      const back = await writeDown(rows, { due: v.later ? v.due : undefined, bill: file, plan: plan ?? undefined });
      setTrade({ draft: null }); void dropBill("draft");
      setStep("done");
      requestAnimationFrame(() => { scrollTo({ top: 0 }); head.current?.focus({ preventScroll: true }); });
      // a second tap of the same thumb must not land on "Undo", which comes up where "Save" was
      setTimeout(() => say(fill(sale ? t.savedSale : t.savedCost, { n: formatMoney(amount) }), () => { back(); setStamp(Date.now()); setStep("check"); }), 800);
    } catch { say(t.failed); }
    setBusy(false);
  };
  const pick = async (f?: File) => {
    if (!f) return;
    if (f.size > MAX_FILE) return setFileNote(t.bill.big);
    if (!TYPES.includes(f.type)) return setFileNote(t.bill.type);
    setFileNote("");
    const small = await smaller(f);
    setFile(small); set({ bill: f.name.slice(0, 80) });
    void keepBill("draft", small).catch(() => undefined);
  };
  const clear = () => { setV({ ...begin(new URLSearchParams(), today).v, kind: v.kind, season: v.season, category: "inputs", what: "", who: "", date: today, amount: "", qty: "", price: "", per: "bag", cut: "", much: "", later: false, due: "", bill: "" }); setFile(null); setFound(null); setWrong({}); setStep("write"); void dropBill("draft"); };

  const slip = <Slip v={v} name={name} amount={amount} cut={cut} sum={sum} />;
  if (step === "done") return <Done v={v} amount={amount ?? 0} head={head} more={clear} />;
  if (step === "check") return (
    <>
      <PageHead title={t.checkTitle} note={t.checkNote} />
      <Steps names={[t.steps[0]!, t.steps[1]!]} at={1} />
      <div className={s.check} ref={head} tabIndex={-1}>
        {slip}
        <div className={kit.stack}>
          {double && <Note tone="warn" icon={TriangleAlert}><strong>{t.double}</strong><p>{fill(t.doubleNote, { what: titleOf(double), day: shortDay(double.date) })}</p><Tick label={t.doubleYes} on={again} set={setAgain} /></Note>}
          {plans.length > 0 && <Panel id="plan" title={t.plan.title} note={t.plan.note}><div className={s.plans}>{plans.map((p) => <Tick key={p.id} label={titleOf(p)} note={fill(t.plan.was, { n: formatMoney(p.amount), day: shortDay(p.date) })} on={plan === p.id} set={(on) => setPlan(on ? p.id : null)} />)}</div></Panel>}
          <p className={s.stays}>{t.stays}</p>
          <div className={kit.foot}><Button big icon={ArrowLeft} onClick={() => setStep("write")}>{t.change}</Button><Button big look="main" icon={Check} disabled={busy || (!!double && !again)} onClick={save}>{t.save}</Button></div>
        </div>
      </div>
    </>
  );
  return (
    <>
      <PageHead title={t.titles[v.kind]} note={t.notes[v.kind]} back={{ href: "/app/money", label: t.back }} />
      <Steps names={[t.steps[0]!, t.steps[1]!]} at={0} />
      <div className={s.page}>
        <form ref={form} className={kit.stack} noValidate onSubmit={(e) => { e.preventDefault(); check(); }}>
          {found !== null && touched && <Note tone="info" icon={RotateCcw}><strong>{t.found}</strong> {t.foundNote} <button type="button" className={s.link} onClick={clear}>{t.fresh}</button></Note>}
          <section className={s.sheet}>
            <Tabs name={t.kind} on={v.kind} set={(kind) => kind !== v.kind && set({ kind, what: "", who: "" })} items={[{ id: "expense", label: t.kinds.expense }, { id: "sale", label: t.kinds.sale }]} />
            {sale ? <>
              <Field label={t.qty} error={wrong.qty} hint={sum ? fill(v.unit === "bag" ? t.isQuintal : t.isBags, { n: num(v.unit === "bag" ? sum.quintal : sum.bags) }) : t.bagHint}>{(a) => <div className={s.two}><span className={s.big}><Input {...a} inputMode="decimal" autoComplete="off" value={v.qty} placeholder="0" onChange={(e) => set({ qty: clean(e.target.value) })} /></span><Pick label={t.unit} on={v.unit} set={(unit) => set({ unit })} items={[["bag", t.units.bag], ["q", t.units.q]]} /></div>}</Field>
              <Field label={t.price} error={wrong.price} hint={<Versus v={v} sum={sum} />}>{(a) => <div className={s.two}><span className={s.big}><Input {...a} before="₹" inputMode="decimal" autoComplete="off" value={v.price} placeholder="0" onChange={(e) => set({ price: clean(e.target.value) })} /></span><Pick label={t.per} on={v.per} set={(per) => set({ per })} items={[["bag", t.pers.bag], ["q", t.pers.q], ["all", t.pers.all]]} /></div>}</Field>
              <div className={kit.pair}>
                <Field label={t.sold} optional>{(a) => <Input {...a} value={v.what} maxLength={140} placeholder={t.paddy} onChange={(e) => set({ what: e.target.value })} />}</Field>
                <Field label={t.buyer} optional>{(a) => <Input {...a} value={v.who} maxLength={80} placeholder={t.buyerHint} onChange={(e) => set({ who: e.target.value })} />}</Field>
              </div>
              <Field label={t.cut} optional error={wrong.cut} hint={t.cutHint}>{(a) => <Input {...a} before="₹" inputMode="decimal" value={v.cut} placeholder="0" onChange={(e) => set({ cut: clean(e.target.value) })} />}</Field>
            </> : <>
              <Field label={t.amount} error={wrong.amount} hint={amount ? fill(t.words, { n: cap(inWords(amount / 100)) }) : t.amountHint}>{(a) => <span className={s.big}><Input {...a} before="₹" inputMode="decimal" autoComplete="off" value={v.amount} placeholder="0" onChange={(e) => set({ amount: clean(e.target.value) })} /></span>}</Field>
              <div className={s.cats}><p aria-hidden="true">{t.category}</p><Choice label={t.category} on={v.category} set={(category) => set({ category, what: t.often[v.category]?.includes(v.what) ? "" : v.what })} items={COST_CATEGORIES.map((c) => ({ id: c as string, label: t.cats[c]!, icon: ICON[c], tint: v.category === c ? ("green" as const) : ("plain" as const) }))} /></div>
              <div><Field label={t.what} optional>{(a) => <Input {...a} value={v.what} maxLength={140} placeholder={t.whatHint[v.category]} onChange={(e) => set({ what: e.target.value })} />}</Field>
                <div className={s.chips}>{t.often[v.category]?.map((x) => <button key={x} type="button" aria-pressed={v.what === x} onClick={() => set({ what: v.what === x ? "" : x })}>{x}</button>)}</div></div>
              <div className={kit.pair}>
                <Field label={t.shop} optional>{(a) => <Input {...a} value={v.who} maxLength={80} placeholder={t.shopHint} onChange={(e) => set({ who: e.target.value })} />}</Field>
                <Field label={t.much} optional error={wrong.much}>{(a) => <div className={s.two}><Input {...a} inputMode="decimal" value={v.much} placeholder="0" onChange={(e) => set({ much: clean(e.target.value) })} /><Select aria-label={t.unit} value={v.measure} onChange={(e) => set({ measure: e.target.value })}>{MEASURES.map((m) => <option key={m} value={m}>{t.measures[m]}</option>)}</Select></div>}</Field>
              </div>
            </>}
            <Field label={t.when} error={wrong.date}>{(a) => <div className={s.day}><Input {...a} type="date" max={today} value={v.date} onChange={(e) => set({ date: e.target.value })} /><div className={s.chips}>{([[today, t.today], [addDays(today, -1), t.yesterday]] as const).map(([day, label]) => <button key={day} type="button" aria-pressed={v.date === day} onClick={() => set({ date: day })}>{label}</button>)}</div></div>}</Field>
            <div className={s.block}><p aria-hidden="true">{sale ? t.gotIt : t.paidIt}</p><Choice label={sale ? t.gotIt : t.paidIt} on={v.later ? "later" : "now"} set={(x) => set({ later: x === "later", due: x === "later" && !v.due ? addDays(isDay(v.date) ? v.date : today, 30) : v.due })} items={[{ id: "now", label: sale ? t.got : t.paid, icon: Banknote, tint: "green" }, { id: "later", label: sale ? t.gotLater : t.credit, icon: Scale, tint: "amber" }]} />
              {v.later && <motion.div initial={{ opacity: 0, y: -6 }} animate={{ opacity: 1, y: 0 }}><Field label={sale ? t.dueSale : t.dueCost} error={wrong.due} hint={t.dueHint}>{(a) => <Input {...a} type="date" min={v.date} value={v.due} onChange={(e) => set({ due: e.target.value })} />}</Field></motion.div>}</div>
            <div className={s.block}><p aria-hidden="true">{t.season}</p><Choice label={t.season} on={v.season} set={(season) => set({ season })} items={SEASONS.map((x) => ({ id: x.id as string, label: x.name }))} /></div>
            <Bill file={file} name={v.bill} note={fileNote} pick={pick} drop={() => { setFile(null); set({ bill: "" }); void dropBill("draft"); }} />
          </section>
          <div className={s.go}><Button type="submit" big look="main">{t.toCheck}<ArrowRight size={18} aria-hidden="true" /></Button><p>{t.kept}</p></div>
        </form>
        <aside className={s.side} aria-label={t.slip}>{slip}</aside>
      </div>
    </>
  );
}
const cap = (x: string) => x.charAt(0).toUpperCase() + x.slice(1);
const num = (h: number) => (h / 100).toLocaleString("en-IN", { maximumFractionDigits: 2 });

/** Two or three answers in one bar, for the unit beside a number. */
const Pick = <T extends string>({ label, on, set, items }: { label: string; on: T; set: (x: T) => void; items: [T, string][] }) => <span className={s.pick} role="group" aria-label={label}>{items.map(([id, name]) => <button key={id} type="button" aria-pressed={on === id} onClick={() => set(id)}>{name}</button>)}</span>;

const isPaddy = (what: string) => !what.trim() || /paddy|dhan|వరి|ధాన్యం/i.test(what);
/** The price held against the government's, in the unit the farmer typed. A price far from any real one is most often a wrong unit. */
function Versus({ v, sum }: { v: Draft; sum: ReturnType<typeof saleSum> | null }) {
  const { d } = useI18n();
  const t = d.inside.trade.entry;
  if (!sum || !isPaddy(v.what)) return <>{t.priceHint}</>;
  const by = sum.perQ - support.price * 100, bag = Math.round((Math.abs(by) * 3) / 4 / 100);
  if (sum.perQ < 100_000 || sum.perQ > 450_000) return <span className={s.odd}>{fill(t.odd, { n: rupee(sum.perBag / 100) })}</span>;
  return <>{fill(bag === 0 ? t.same : by > 0 ? t.above : t.below, { bag: rupee(sum.perBag / 100), q: rupee(sum.perQ / 100), by: rupee(bag) })}</>;
}

/** The bill, writing itself while the form is filled in. */
function Slip({ v, name, amount, cut, sum }: { v: Draft; name: string; amount: number | null; cut: number; sum: ReturnType<typeof saleSum> | null }) {
  const { d } = useI18n();
  const t = d.inside.trade.entry, p = t.slipWords;
  const sale = v.kind === "sale";
  const b = useBooks(isSeason(v.season) ? v.season : "ssn-kharif-2026");
  const after = b.now + ((amount ?? 0) * (sale ? 1 : -1) - cut) / 100;
  const spent = b.parts.find((x) => x.id === v.category)?.spent ?? 0;
  const bags = sum ? sum.bags / 100 : 0, each = bags > 160 ? Math.ceil(bags / 160) : 1;
  const rows: [string, string | null][] = [
    ...(sale ? ([[p.much, sum ? fill(p.sizes, { bags: num(sum.bags), q: num(sum.quintal) }) : null], [p.price, sum ? fill(p.prices, { bag: rupee(sum.perBag / 100), q: rupee(sum.perQ / 100) }) : null]] as [string, string | null][]) : ([[p.for, d.inside.desk.costs.parts[v.category] ?? v.category], ...(v.much ? [[p.much, `${v.much} ${t.measures[v.measure]}`]] : [])] as [string, string | null][])),
    [sale ? p.buyer : p.shop, v.who.trim() || null],
    [p.money, v.later ? (isDay(v.due) ? fill(sale ? p.comes : p.pay, { day: shortDay(v.due) }) : null) : sale ? t.got : t.paid],
    [p.season, SEASONS.find((x) => x.id === v.season)?.name ?? null], [p.bill, v.bill || p.none],
  ];
  return (
    <div className={s.shade}><div className={s.slip}>
      <header><Tile icon={sale ? Banknote : FileText} tint={sale ? "blue" : "amber"} /><span><strong>{name}</strong><small>{isDay(v.date) ? fullDay(noon(v.date)) : p.noDay}</small></span></header>
      <p className={s.sum} data-blank={!amount || undefined}>{formatMoney(amount ?? 0)}</p>
      {sale && bags > 0 && <><Lined n={Math.ceil(bags / each)} size="l" fills={[{ from: 0, to: ((bags - (amount ? (cut / amount) * bags : 0)) / each), tone: TONE.sold }, { from: (bags - (amount ? (cut / amount) * bags : 0)) / each, to: bags / each, tone: TONE.spent }]} /><small className={s.each}>{each === 1 ? p.line : fill(p.lines, { n: each })}</small></>}
      <dl>{rows.map(([k, x]) => <div key={k} data-blank={x === null || undefined}><dt>{k}</dt><dd>{x ?? p.blank}</dd></div>)}
        {cut > 0 && <><div><dt>{p.cut}</dt><dd>{formatMoney(-cut)}</dd></div><div data-total=""><dt>{p.get}</dt><dd>{formatMoney((amount ?? 0) - cut)}</dd></div></>}</dl>
      {!!amount && <footer>{!sale && <p><span>{fill(p.kindAfter, { kind: d.inside.trade.money.short[v.category]!.toLowerCase() })}</span><b>{rupee(spent + amount / 100)}</b></p>}<p><span>{p.after}</span><b data-bad={after < 0 || undefined}>{rupee(after)}</b></p></footer>}
    </div></div>
  );
}

function Bill({ file, name, note, pick, drop }: { file: Blob | null; name: string; note: string; pick: (f?: File) => void; drop: () => void }) {
  const { d } = useI18n();
  const t = d.inside.trade.entry.bill;
  const input = useRef<HTMLInputElement>(null);
  return (
    <div className={s.block}><p>{t.title}</p>
      <input ref={input} type="file" className="sr" tabIndex={-1} aria-label={t.add} accept={TYPES.join(",")} onChange={(e) => { pick(e.target.files?.[0]); e.target.value = ""; }} />
      {name ? <div className={s.bill}><Photo blob={file} name={name} /><span><strong>{name}</strong><small>{file ? t.here : t.told}</small></span><button type="button" aria-label={t.remove} onClick={drop}><X size={18} /></button></div>
        : <button type="button" className={s.add} onClick={() => input.current?.click()}><Tile icon={Camera} tint="green" /><span><strong>{t.add}</strong><small>{t.why}</small></span><Plus size={18} aria-hidden="true" /></button>}
      {note && <p className={s.odd} role="alert">{note}</p>}
    </div>
  );
}
export function Photo({ blob, name, large }: { blob: Blob | null | undefined; name: string; large?: boolean }) {
  if (!blob?.type.startsWith("image/")) return <Tile icon={FileText} tint="plain" />;
  // eslint-disable-next-line @next/next/no-img-element -- a photo from this phone, never sent anywhere
  return <img alt={name} className={large ? s.photo : s.thumb} ref={(el) => { if (!el) return; const url = URL.createObjectURL(blob); el.src = url; return () => URL.revokeObjectURL(url); }} />;
}

/** It is in the book; what changed, and what people do next. */
function Done({ v, amount, head, more }: { v: Draft; amount: number; head: React.RefObject<HTMLDivElement | null>; more: () => void }) {
  const { d } = useI18n();
  const t = d.inside.trade.entry.done;
  const b = useBooks(isSeason(v.season) ? v.season : "ssn-kharif-2026");
  return (
    <div className={s.done} ref={head} tabIndex={-1}>
      <motion.span initial={{ scale: 0.4, opacity: 0 }} animate={{ scale: 1, opacity: 1 }} transition={{ type: "spring", stiffness: 300, damping: 18 }}><CircleCheck size={40} strokeWidth={1.8} aria-hidden="true" /></motion.span>
      <h1>{fill(v.kind === "sale" ? t.sale : t.cost, { n: formatMoney(amount) })}</h1>
      <p>{fill(b.now >= 0 ? t.profit : t.short, { n: rupee(Math.abs(b.now)), season: SEASONS.find((x) => x.id === v.season)?.name ?? "" })} {v.later && t.later}</p>
      <div><Button look="main" big icon={Plus} onClick={more}>{v.kind === "sale" ? t.moreSale : t.moreCost}</Button><ButtonLink big href="/app/money/ledger">{t.book}</ButtonLink><ButtonLink big look="plain" href="/app/today">{t.today}</ButtonLink></div>
      <small className={desk.src}>{d.inside.trade.entry.stays}</small>
    </div>
  );
}
