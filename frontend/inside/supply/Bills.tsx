"use client";
/** Did it read my bill right? The pile, the sheet itself, and beside every line the strip of the photo it was read from. */
import { ArrowRight, BookOpenCheck, Camera, Check as Tickmark, FileWarning, ImageOff, Maximize2, Minimize2, PencilLine, ScanEye, ShieldCheck, Trash2, Undo2 } from "lucide-react";
import Link from "@/inside/Link";
import { useSearchParams } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { useToday } from "@/grain/app/now";
import { usePageControl } from "@/lib/assistant/store";
import { prepare } from "@/lib/data/eye";
import { parseRupees } from "@/lib/format";
import { own as mineWords } from "@/lib/i18n/own";
import { useI18n } from "@/lib/i18n";
import { useHydrated } from "@/lib/store";
import { Badge, Button, ButtonLink, desk, Empty, Ghost, Input, kit, Note, PageHead, Panel, say } from "../kit";
import { fill, shortDay } from "../words";
import { wholePacks } from "./judge";
import { useBills, useTwin, type Bill } from "./data";
import { LINES, Paper, place, type LineKey } from "./Paper";
import { money, turnTo } from "./say";
import { dropPhoto, getPhoto, keep, putPhoto, uid, useSupply, type BillState, type OwnBill } from "./store";
import s from "./bills.module.css";

const FRESH: BillState = { values: {}, none: [], state: "read" };
const put = (id: string, x: Partial<BillState>) => keep("bills", (o) => ({ ...o, [id]: { ...FRESH, ...o[id], ...x } }));
const paise = (v: string) => (v.trim() === "" ? null : parseRupees(v));
/** Lines that were hard to read and that nobody has put right yet. */
const unsure = (b: Bill, st: BillState) => (st.state === "read" ? b.fields.filter((f) => f.confidence === "low" && st.values[f.key] === undefined && !st.none.includes(f.key)).map((f) => f.key as string) : []);

export function Bills() {
  const ready = useHydrated(), { d } = useI18n();
  if (!ready) return <><PageHead title={d.inside.supply.bills.pile} back={{ href: "/app/inputs", label: d.inside.supply.back }} /><Ghost h="30rem" /></>;
  return <Desk />;
}

function Desk() {
  const { d } = useI18n(), t = d.inside.supply.bills;
  const params = useSearchParams(), today = useToday();
  const bills = useBills(), mine = useSupply((x) => x.mine), states = useSupply((x) => x.bills);
  const [picked, setPicked] = useState<string | null>(params.get("bill"));
  const [bad, setBad] = useState<string | null>(null);
  const cam = useRef<HTMLInputElement>(null);
  const of = (id: string) => states[id] ?? FRESH;
  const twin = (b: Bill) => (of(b.id).apart ? null : b.twin); // "it is a separate bill": then it is one that is still missing
  const open = bills.filter((b) => of(b.id).state === "read" && !twin(b)).length + mine.filter((m) => of(m.id).state === "read").length + bills.filter((b) => twin(b) && of(b.id).state === "read" && !b.fields.some((f) => f.key === "invoice" && twin(b)!.what.includes(f.value))).length;
  const owed = bills.filter((b) => b.kind === "receipt" && !twin(b) && of(b.id).state !== "rejected").reduce((a, b) => a + (paise(of(b.id).values.price ?? "") ?? b.price) + (paise(of(b.id).values.delivery ?? "") ?? b.delivery), 0);
  const id = [...mine.map((m) => m.id), ...bills.map((b) => b.id)].includes(picked ?? "") ? picked! : mine[0]?.id ?? bills[0]?.id ?? "";
  const choose = (x: string) => { setPicked(x); requestAnimationFrame(() => document.getElementById(`pile-${x}`)?.scrollIntoView({ inline: "center", block: "nearest" })); turnTo(`/app/inputs/documents?bill=${x}`, "replace"); };
  usePageControl("inputs_documents", (p) => { if (typeof p.docId === "string" && bills.some((b) => b.id === p.docId)) choose(p.docId); });
  const add = async (f: File | undefined) => {
    setBad(null);
    if (!f) return;
    if (f.type && !f.type.startsWith("image/")) return setBad(t.badType);
    if (f.size > 25 * 1024 * 1024) return setBad(t.badSize);
    try {
      const p = await prepare(f), key = uid("bill");
      URL.revokeObjectURL(p.previewUrl);
      const ok = await putPhoto(key, p.upload);
      keep("mine", (o) => [{ id: key, day: today, name: f.name.slice(0, 80), photo: ok }, ...o].slice(0, 40)); choose(key);
      say(ok ? t.added : t.notKept);
    } catch { setBad(t.badOpen); }
  };
  const bill = bills.find((b) => b.id === id), own = mine.find((m) => m.id === id);
  return (
    <>
      <PageHead title={!id ? mineWords.bills.title : open > 1 ? fill(t.many, { n: open }) : open ? t.one : t.none} note={!id ? mineWords.bills.note : owed ? fill(t.noteSum, { sum: money(owed) }) : t.noteNone} back={{ href: "/app/inputs", label: d.inside.supply.back }}><Button look="main" icon={Camera} onClick={() => cam.current?.click()}>{t.photo}</Button></PageHead>
      <input ref={cam} type="file" accept="image/*" hidden onChange={(e) => { void add(e.target.files?.[0]); e.target.value = ""; }} />
      {bad && <div role="alert" className={s.bad}><Note tone="warn" icon={FileWarning}>{bad}</Note></div>}
      {id && <ul className={s.pile} aria-label={t.pile}>
        {mine.map((m) => <li key={m.id} id={`pile-${m.id}`}><button type="button" aria-pressed={m.id === id} onClick={() => choose(m.id)}><span className={s.thumb}><Photo b={m} small /></span><strong>{of(m.id).values.product || fill(t.own, { day: shortDay(m.day) })}</strong><State b={null} st={of(m.id)} m={m} /></button></li>)}
        {bills.map((b) => <li key={b.id} id={`pile-${b.id}`}><button type="button" aria-pressed={b.id === id} onClick={() => choose(b.id)}><span className={s.thumb}><Paper bill={b} low={unsure(b, of(b.id))} /></span><strong>{d.inside.supply.names[b.productId]}, {t.kinds[b.kind].toLowerCase()}</strong><State b={b} st={of(b.id)} /></button></li>)}
      </ul>}
      {bill ? <Sheet key={bill.id} b={bill} st={of(bill.id)} /> : own && <Sheet key={own.id} own={own} st={of(own.id)} onGone={() => setPicked(null)} />}
    </>
  );
}

function State({ b, st, m }: { b: Bill | null; st: BillState; m?: OwnBill }) {
  const { d } = useI18n(), t = d.inside.supply.bills.states;
  const twin = useTwin({ invoice: st.values.invoice, total: null });
  if (st.state === "rejected") return <Badge tone="plain">{t.rejected}</Badge>;
  if (m) return twin ? <Badge tone="good">{t.ledger}</Badge> : st.state === "right" ? <Badge tone="good">{t.right}</Badge> : <Badge tone="warn">{t.typing}</Badge>;
  if (b!.twin && !st.apart) return b!.duplicateOf ? <Badge tone="warn">{t.twin}</Badge> : <Badge tone="good">{t.ledger}</Badge>;
  if (st.state === "right") return <Badge tone="good">{t.right}</Badge>;
  const n = unsure(b!, st).length;
  return n ? <Badge tone="warn">{fill(t.look, { n })}</Badge> : <Badge tone="info">{t.read}</Badge>;
}

/** A photo of the farmer's own, read back from this phone. */
function Photo({ b, small }: { b: OwnBill; small?: boolean }) {
  const { d } = useI18n();
  const [url, setUrl] = useState<string | null | undefined>(undefined);
  useEffect(() => {
    let live = true, made: string | null = null;
    void getPhoto(b.id).then((x) => { if (!live) return; made = x ? URL.createObjectURL(x) : null; setUrl(made); });
    return () => { live = false; if (made) URL.revokeObjectURL(made); };
  }, [b.id]);
  if (url === null) return <span className={s.lost}><ImageOff size={small ? 22 : 30} strokeWidth={1.5} aria-hidden="true" />{!small && <small>{d.inside.supply.bills.lost}</small>}</span>;
  // eslint-disable-next-line @next/next/no-img-element -- a picture kept on this phone, not one the server can serve
  return url ? <img src={url} alt={small ? "" : d.inside.supply.bills.sheet} /> : null;
}

function Sheet({ b, own, st, onGone }: { b?: Bill; own?: OwnBill; st: BillState; onGone?: () => void }) {
  const { d } = useI18n(), t = d.inside.supply.bills, today = useToday();
  const id = (b ?? own!).id, isBill = !b || b.kind === "receipt";
  const [on, setOn] = useState<LineKey | null>(null), [near, setNear] = useState(false), [tried, setTried] = useState(false);
  const rows = LINES.filter((k) => !b || b.fields.some((f) => f.key === k)), low = b ? unsure(b, st) : [];
  const raw = (k: LineKey) => b?.fields.find((f) => f.key === k)?.value ?? "", gone = (k: LineKey) => st.none.includes(k);
  const v = (k: LineKey) => (gone(k) ? "" : st.values[k] ?? raw(k));
  const price = paise(v("price")), delivery = v("delivery").trim() === "" ? 0 : paise(v("delivery")), total = price !== null && delivery !== null ? price + delivery : null;
  const twin = useTwin({ invoice: b ? undefined : st.values.invoice, total: b ? null : total, day: b ? undefined : v("date") });
  const day = v("date");
  const wrong: Partial<Record<LineKey, string>> = { ...(v("product").trim() ? {} : { product: t.wrong.product }), ...(price ? {} : { price: t.wrong.price }), ...(delivery === null ? { delivery: t.wrong.delivery } : {}), ...(rows.includes("qty") && v("qty") !== "" && wholePacks(v("qty")) === null ? { qty: t.wrong.qty } : {}), ...(isBill ? (!/^\d{4}-\d{2}-\d{2}$/.test(day) ? { date: t.wrong.date } : day > today ? { date: t.wrong.ahead } : {}) : {}) };
  const write = (k: LineKey, x: string) => put(id, { values: { ...st.values, [k]: x.slice(0, 80) }, none: st.none.filter((n) => n !== k) });
  const locked = st.state !== "read", listed = b?.twin && !st.apart ? b.twin : null;
  const sure = () => { setTried(true); const first = rows.find((k) => wrong[k]); if (first) { document.getElementById(`line-${first}`)?.focus(); return; } say(isBill ? t.saved : t.savedLabel, put(id, { state: "right" })); };
  const q = new URLSearchParams({ kind: "expense", category: "inputs", amount: total === null ? "" : (total / 100).toFixed(total % 100 ? 2 : 0), date: day || today, vendor: v("seller"), desc: [v("product"), v("pack") && `${v("qty") && v("qty") !== "1" ? `${v("qty")} x ` : ""}${v("pack")}`, v("invoice") && `bill ${v("invoice")}`].filter(Boolean).join(", "), receipt: "1" });
  return (
    <div className={`${kit.grid} ${s.desk}`}>
      <section className={`${desk.w5} ${s.table}`} aria-label={isBill ? t.sheet : t.sheetLabel} data-near={near || undefined}>
        <div>{b ? <Paper bill={b} on={on} low={low} /> : <Photo b={own!} />}</div>
        <button type="button" onClick={() => setNear(!near)}>{near ? <Minimize2 size={16} aria-hidden="true" /> : <Maximize2 size={16} aria-hidden="true" />}{near ? t.shrink : t.grow}</button>
      </section>
      <Panel id="lines" title={b ? t.lines : t.linesOwn} note={b ? t.linesNote : t.linesOwnNote} className={desk.w7} tools={b ? <Badge tone="plain">{d.inside.supply.sample}</Badge> : undefined}>
        {st.state === "rejected" ? <Empty icon={Undo2} title={t.aside} note={t.asideNote}><Button onClick={() => { put(id, { state: "read" }); say(t.restored); }}>{t.restore}</Button></Empty> : (
          <>
            {listed && <div className={s.twin}><Note tone={b!.duplicateOf ? "warn" : "good"} icon={b!.duplicateOf ? FileWarning : BookOpenCheck}><strong>{b!.duplicateOf ? t.twin : t.inLedger}</strong><p>{b!.duplicateOf ? fill(t.twinNote, { what: listed.what, sum: money(listed.amount), day: shortDay(listed.day), mine: money(b!.price + b!.delivery), date: shortDay(b!.date) }) : fill(t.inLedgerNote, { what: listed.what, sum: money(listed.amount), day: shortDay(listed.day) })}</p>{b!.duplicateOf && <p className={s.pick}><ButtonLink href="/app/money/ledger">{t.twinOpen}</ButtonLink><Button look="plain" onClick={() => put(id, { apart: true })}>{t.apart}</Button></p>}</Note></div>}
            {!b && twin && <div className={s.twin}><Note tone="warn" icon={FileWarning}><strong>{t.twin}</strong><p>{twin.what}, {shortDay(twin.day)}</p></Note></div>}
            <ul className={s.lines} data-own={!b || undefined}>
              {rows.map((k) => {
                const hard = low.includes(k), err = tried ? wrong[k] : undefined, fixed = b && st.values[k] !== undefined && st.values[k] !== raw(k), about = err ? `about-${k}` : hard ? `about-${k}` : undefined;
                return (
                  <li key={k} data-hard={hard || undefined} data-on={on === k || undefined} data-gone={gone(k) || undefined} onFocus={() => setOn(k)} onPointerEnter={() => setOn(k)}>
                    {b && <span className={s.strip}>{place(b, k) && <Paper bill={b} part={k} low={low} />}</span>}
                    <div>
                      <label htmlFor={`line-${k}`}>{t.fields[k]}{hard && <em>{t.hard}</em>}{fixed && !locked && <em data-ok="">{t.fixed}</em>}</label>
                      {gone(k) ? <p className={s.absent}>{t.absent}</p> : <Input id={`line-${k}`} aria-describedby={about} {...(err ? { "aria-invalid": true } : {})} disabled={locked} type={k === "date" ? "date" : "text"} inputMode={k === "price" || k === "delivery" ? "decimal" : k === "qty" ? "numeric" : undefined} before={k === "price" || k === "delivery" ? "₹" : undefined} max={k === "date" ? today : undefined} value={v(k)} onChange={(e) => write(k, e.target.value)} />}
                      {(err || hard) && <small id={`about-${k}`} role={err ? "alert" : undefined} data-bad={err ? "" : undefined}>{err ?? t.notes[k === "pack" && !raw(k) ? "nopack" : k]}</small>}
                    </div>
                    {!locked && ["pack", "qty", "delivery", "seller", "invoice"].includes(k) && <button type="button" className={s.not} onClick={() => put(id, { none: gone(k) ? st.none.filter((n) => n !== k) : [...st.none, k] })}>{gone(k) ? t.back : t.absent}</button>}
                  </li>
                );
              })}
            </ul>
            <footer className={s.foot}>
              {total !== null && <p><strong>{fill(t.total, { sum: money(total) })}</strong><span>{fill(t.sum, { a: money(price!), b: money(delivery!) })}</span></p>}
              <div>
                {!locked ? <Button big look="main" icon={Tickmark} onClick={sure}>{t.right}</Button> : isBill && !listed ? <ButtonLink big look="main" icon={BookOpenCheck} href={`/app/money/entries/new?${q}`}>{t.ledger}</ButtonLink> : null}
                {b && <ButtonLink big look={locked && !isBill ? "main" : "soft"} icon={ShieldCheck} href={`/app/inputs/check?bill=${id}`}>{t.check}</ButtonLink>}
                {locked && <Button big look="plain" icon={PencilLine} onClick={() => put(id, { state: "read" })}>{t.edit}</Button>}
                {!locked && b && <Button big look="plain" onClick={() => say(t.rejected, put(id, { state: "rejected" }))}>{t.reject}</Button>}
                {own && <Button big look="plain" icon={Trash2} onClick={() => { void dropPhoto(id); keep("mine", (o) => o.filter((m) => m.id !== id)); onGone?.(); say(t.removed); }}>{t.remove}</Button>}
              </div>
              {own && <Link className={s.eye} href="/app/eye"><ScanEye size={20} aria-hidden="true" /><span>{t.pack} <b>{t.packGo}</b></span><ArrowRight size={16} aria-hidden="true" /></Link>}
            </footer>
          </>
        )}
      </Panel>
    </div>
  );
}
