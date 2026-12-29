"use client";
/** What was really saved. Each purchase is held against another true price for the very same thing, line by line; a loss stays in sight, and nothing is counted without proof. */
import { BadgeCheck, CircleDashed, Download, PackageOpen, PiggyBank, Plus, ReceiptText, Ruler, Trash2 } from "lucide-react";
import Link from "@/inside/Link";
import { useState } from "react";
import { useToday } from "@/grain/app/now";
import { usePageControl } from "@/lib/assistant/store";
import { useCatalog } from "@/lib/data";
import { csvCell, formatMoney, parseRupees } from "@/lib/format";
import { useI18n } from "@/lib/i18n";
import { TONE } from "../desk/look";
import { Badge, Button, desk, Drawer, Empty, Facts, Field, Input, Item, kit, Lined, List, Note, PageHead, Panel, say, Select, Tabs, Tick } from "../kit";
import { fill, rupee, shortDay } from "../words";
import { useOwnFarm } from "../land/own";
import { useBook } from "./data";
import { Nav } from "./Nav";
import { setTrade, useTrade, type Result } from "./store";
import { lineWorth, savingState, titleOf } from "./sums";
import s from "./saved.module.css";

interface Row { id: string; title: string; other: number; paid: number; state: ReturnType<typeof savingState>; note: string; mine?: Result }
const plain = (x: string) => x.replace(/\s+—\s+/g, ", ");

export function Saved() {
  const { d } = useI18n();
  const t = d.inside.trade.saved;
  const { ATTRIBUTION, OUTCOMES } = useCatalog(), farm = useOwnFarm();
  const book = useBook(), results = useTrade((x) => x.results), today = useToday();
  const [against, setAgainst] = useState<"quote" | "prior">("quote");
  const [open, setOpen] = useState<string | null>(null);
  const [edit, setEdit] = useState<Result | "new" | null>(null);
  usePageControl("outcomes", (p) => { if (p.openRecord === true) setEdit("new"); });
  usePageControl("attribution", (p) => { if (p.baseline === "quote" || p.baseline === "prior") setAgainst(p.baseline); });
  const billed = (id?: string) => book.some((e) => e.id === id && e.status === "posted" && e.proof === "verified-receipt");
  const rows: Row[] = [
    ...results.map((r): Row => ({ id: r.id, title: r.title, other: r.other, paid: r.paid, state: savingState({ same: r.same, bill: billed(r.entry) }), note: "", mine: r })),
    ...(farm ? [] : ATTRIBUTION).flatMap((a): Row[] => (a.kind === "verified" ? [{ id: a.id, title: plain(a.label.en), other: a.baseline, paid: a.actual, state: "counted", note: t.notes[a.id] ?? plain(a.note.en) }] : [])),
  ];
  const counted = rows.filter((r) => r.state === "counted"), waiting = rows.filter((r) => r.state !== "counted");
  const total = counted.reduce((a, r) => a + r.other - r.paid, 0), guess = farm ? undefined : ATTRIBUTION.find((a) => a.kind === "estimated");
  const unit = lineWorth(Math.max(1, ...counted.flatMap((r) => [r.other, r.paid])) / 100), most = Math.max(1, ...counted.flatMap((r) => [r.other, r.paid])) / 100 / unit;
  const one = rows.find((r) => r.id === open);
  const save = () => {
    const c = t.csv;
    const lines = [[c.what, c.other, c.paid, c.saved, c.state, c.from], ...rows.map((r) => [r.title, r.other / 100, r.paid / 100, (r.other - r.paid) / 100, t.states[r.state], r.mine ? c.mine : c.sample])];
    const a = document.createElement("a");
    a.href = URL.createObjectURL(new Blob([`\ufeff${lines.map((r) => r.map(csvCell).join(",")).join("\r\n")}`], { type: "text/csv;charset=utf-8" }));
    a.download = `kairos-savings-${today}.csv`; a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
    say(t.savedFile);
  };
  const drop = (r: Result) => { const all = useTrade.getState().results; setTrade({ results: all.filter((x) => x.id !== r.id) }); say(fill(t.dropped, { what: r.title }), () => setTrade({ results: all })); setOpen(null); };
  return (
    <>
      <Nav of="money" />
      <PageHead title={!counted.length ? t.none : total >= 0 ? fill(t.lead, { n: formatMoney(total) }) : fill(t.loss, { n: formatMoney(-total) })} note={t.note}>
        <Button icon={Download} onClick={save}>{t.download}</Button><Button look="main" icon={Plus} onClick={() => setEdit("new")}>{t.add}</Button>
      </PageHead>
      <div className={kit.grid}>
        <Panel id="proved" title={t.title} note={against === "quote" ? t.titleNote : undefined} className={desk.w12} flush tools={<Tabs name={t.compare} on={against} set={setAgainst} items={(["quote", "prior"] as const).map((id) => ({ id, label: t.against[id] }))} />}>
          {against === "prior" ? <div className={desk.pad}><Note icon={Ruler}>{t.prior}</Note></div>
            : !counted.length ? <Empty icon={PiggyBank} title={t.none} note={t.noneNote} />
              : <ul className={s.rows}>{counted.map((r) => { const by = r.other - r.paid, a = Math.min(r.other, r.paid) / 100 / unit; return (
                <li key={r.id}><button type="button" onClick={() => setOpen(r.id)}>
                  <span className={s.name}><strong>{r.title}</strong><small>{r.mine ? t.yours : t.sample}</small></span>
                  <span className={s.bars}>
                    <span><small>{t.other}</small><Lined n={most} fills={[{ from: 0, to: r.other / 100 / unit, tone: "#9aaca2" }]} /><b>{formatMoney(r.other)}</b></span>
                    <span><small>{t.paid}</small><Lined n={most} fills={[{ from: 0, to: a, tone: TONE.spent }, ...(by > 0 ? [{ from: a, to: r.other / 100 / unit, tone: TONE.profit }] : by < 0 ? [{ from: a, to: r.paid / 100 / unit, tone: TONE.loss }] : [])]} /><b>{formatMoney(r.paid)}</b></span>
                  </span>
                  <span className={s.by} data-loss={by < 0 || undefined}><strong>{by > 0 ? "+" : ""}{formatMoney(by)}</strong><small>{by >= 0 ? t.saved : t.over}</small></span>
                </button></li>); })}</ul>}
          {against === "quote" && counted.length > 0 && <ul className={`${desk.legend} ${s.keys}`}><li><i data-kind="box" style={{ "--tone": TONE.profit } as React.CSSProperties} />{t.saved}</li><li><i data-kind="box" style={{ "--tone": TONE.loss } as React.CSSProperties} />{t.over}</li><li className={desk.unit}>{fill(t.line, { n: rupee(unit) })}</li></ul>}
        </Panel>
        {waiting.length > 0 && <Panel id="waiting" title={t.waiting} note={t.waitingNote} className={desk.w12} flush><List>{waiting.map((r) => <Item key={r.id} icon={CircleDashed} tint="amber" title={r.title} note={t.why[r.state === "notSame" ? "notSame" : "noBill"]} end={formatMoney(r.other - r.paid)} endNote={t.notCounted} onClick={() => setOpen(r.id)} />)}</List></Panel>}
        {!farm && <Panel id="results" title={t.results} note={t.resultsNote} className={desk.w7} flush>
          <List>{OUTCOMES.filter((o) => o.state !== "estimated").map((o) => { const bill = o.state === "verified" || billed(o.ledgerId); return <Item key={o.id} icon={o.state === "partial" ? PackageOpen : bill ? BadgeCheck : ReceiptText} tint={bill ? "green" : "amber"} title={plain(o.title.en)} note={t.proof[o.id] ?? plain(o.evidence.en)} end={o.value} endNote={<Badge tone={o.state === "partial" ? "warn" : bill ? "good" : "plain"}>{o.state === "partial" ? t.part : bill ? t.proved : t.told}</Badge>} href={o.actionId ? `/app/actions/${o.actionId}` : `/app/money/ledger?entry=${o.ledgerId}`} />; })}</List>
        </Panel>}
        {guess && "range" in guess && guess.range && <Panel id="guess" title={t.guess} className={desk.w5}><p className={s.range}>{fill(t.range, { a: formatMoney(guess.range[0]), b: formatMoney(guess.range[1]) })}</p><p className={s.quiet}>{t.guessNote}</p></Panel>}
      </div>
      {one && (
        <Drawer title={one.title} note={one.mine ? t.yours : t.sample} close={() => setOpen(null)}>
          <Facts rows={[[t.other, formatMoney(one.other)], [t.paid, formatMoney(one.paid)], [one.other >= one.paid ? t.saved : t.over, formatMoney(Math.abs(one.other - one.paid))], [t.counts, <Badge key="s" tone={one.state === "counted" ? "good" : "warn"}>{t.states[one.state]}</Badge>], ...(one.mine ? [[t.written, shortDay(new Date(one.mine.at + 198e5).toISOString().slice(0, 10))] as [string, string]] : [])]} />
          <h3>{t.whyTitle}</h3><p className={s.quiet}>{one.mine ? (one.state === "counted" ? t.mineProof : t.why[one.state === "notSame" ? "notSame" : "noBill"]) : one.note}</p>
          {one.mine ? <div className={s.acts}>{one.mine.entry && <Link className={desk.go} href={`/app/money/ledger?entry=${one.mine.entry}`}>{t.toEntry}</Link>}<Button onClick={() => { setOpen(null); setEdit(one.mine!); }}>{t.correct}</Button><Button look="danger" icon={Trash2} onClick={() => drop(one.mine!)}>{t.remove}</Button></div> : <Link className={desk.go} href="/app/money/ledger?show=expense">{t.toBook}</Link>}
        </Drawer>
      )}
      {edit && <Write key={edit === "new" ? "new" : edit.id} old={edit === "new" ? null : edit} close={() => setEdit(null)} />}
    </>
  );
}

/** Writing down a saving: two prices for the same thing, and the entry that proves the one that was paid. */
function Write({ old, close }: { old: Result | null; close: () => void }) {
  const { d } = useI18n();
  const t = d.inside.trade.saved, f = t.form;
  const costs = useBook().filter((e) => e.kind === "expense" && e.basis === "actual" && e.status === "posted");
  const [v, setV] = useState({ title: old?.title ?? "", paid: old ? String(old.paid / 100) : "", other: old ? String(old.other / 100) : "", same: old?.same ?? false, entry: old?.entry ?? "" });
  const [bad, setBad] = useState<{ title?: string; paid?: string; other?: string }>({});
  const set = (p: Partial<typeof v>) => { setV((o) => ({ ...o, ...p })); setBad({}); };
  const save = () => {
    const paid = parseRupees(v.paid), other = parseRupees(v.other), e = { ...(v.title.trim() ? {} : { title: f.errTitle }), ...(paid ? {} : { paid: f.errPrice }), ...(other ? {} : { other: f.errPrice }) };
    setBad(e);
    if (Object.keys(e).length) return;
    const all = useTrade.getState().results, r: Result = { id: old?.id ?? `saved-${Date.now().toString(36)}`, title: v.title.trim().slice(0, 80), paid: paid!, other: other!, same: v.same, entry: v.entry || undefined, at: old?.at ?? Date.now() };
    setTrade({ results: old ? all.map((x) => (x.id === old.id ? r : x)) : [r, ...all].slice(0, 200) });
    say(f.said, () => setTrade({ results: all }));
    close();
  };
  const price = (key: "paid" | "other", label: string, hint: string) => <Field label={label} hint={hint} error={bad[key]}>{(a) => <Input {...a} before="₹" inputMode="decimal" value={v[key]} placeholder="0" onChange={(e) => set({ [key]: e.target.value.replace(/[^\d.,]/g, "").slice(0, 12) })} />}</Field>;
  return (
    <Drawer title={old ? f.correct : f.title} note={f.note} close={close}>
      <form className={kit.form} noValidate onSubmit={(e) => { e.preventDefault(); save(); }}>
        <Field label={f.what} error={bad.title}>{(a) => <Input {...a} value={v.title} maxLength={80} placeholder={f.whatHint} onChange={(e) => set({ title: e.target.value })} />}</Field>
        {price("paid", t.paid, f.paidHint)}{price("other", t.other, f.otherHint)}
        <Tick label={f.same} note={f.sameNote} on={v.same} set={(same) => set({ same })} />
        <Field label={f.entry} optional hint={f.entryHint}>{(a) => <Select {...a} value={v.entry} onChange={(e) => set({ entry: e.target.value })}><option value="">{f.noEntry}</option>{costs.map((e) => <option key={e.id} value={e.id}>{`${titleOf(e)}, ${formatMoney(e.amount)}, ${shortDay(e.date)}`}</option>)}</Select>}</Field>
        <Button type="submit" big look="main">{f.save}</Button>
      </form>
    </Drawer>
  );
}
