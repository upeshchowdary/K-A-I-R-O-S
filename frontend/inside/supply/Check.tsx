"use client";
/** Should I buy this, at this price? The pack by photo or by hand, the figures, and one answer with the four seals behind it. */
import { Camera, CircleCheck, ClipboardCheck, ImageUp, IndianRupee, Keyboard, PencilLine, ReceiptText, RotateCcw, ShieldCheck, ShoppingBag, Store, Trash2 } from "lucide-react";
import { useRouter, useSearchParams } from "next/navigation";
import { useRef, useState } from "react";
import { addDays, useToday } from "@/grain/app/now";
import { usePageControl } from "@/lib/assistant/store";
import { prepare, readPhoto } from "@/lib/data/eye";
import { parseRupees } from "@/lib/format";
import { useI18n } from "@/lib/i18n";
import { useDemo, useHydrated } from "@/lib/store";
import { Badge, Button, ButtonLink, Choice, desk, Empty, Field, Ghost, Input, Item, kit, Lined, List, Note, PageHead, Panel, say, Select, Steps, Tick } from "../kit";
import { fill, shortDay } from "../words";
import { BLANK, judge, readForm, type Form, type SizeUnit } from "./judge";
import { useBills, useKnown, useOffers, useProducts, useShed, useTwin, type Bill } from "./data";
import { packOf } from "./pack";
import { Sack } from "./Sack";
import { money, tell, turnTo, weight } from "./say";
import { Seals } from "./Seals";
import { keep, makeSlip, uid, useSupply, type Past } from "./store";
import s from "./check.module.css";

const rupeesOf = (p: number) => (p % 100 ? (p / 100).toFixed(2) : String(p / 100));
export const sizeOf = (g: number, wet: boolean): Pick<Form, "size" | "unit"> => (g >= 1000 ? { size: String(g / 1000), unit: wet ? "l" : "kg" } : { size: g ? String(g) : "", unit: wet ? "ml" : "g" });
/** A bill's lines, with the farmer's corrections, as the form's first values. */
function fromBill(b: Bill, fixed: Record<string, string> | undefined, none: string[], wet: boolean): Form {
  const v = (k: string) => (none.includes(k) ? "" : fixed?.[k] ?? b.fields.find((f) => f.key === k)?.value ?? "");
  const m = /^([\d.]+)\s*(kg|g|ml|l)\b/i.exec(v("pack").trim());
  return { ...BLANK, productId: b.productId === "prd-unknown" ? "other" : b.productId, other: b.productId === "prd-unknown" ? v("product") : "", ...(m ? { size: m[1]!, unit: m[2]!.toLowerCase() as SizeUnit } : sizeOf(b.packG, wet)), packs: v("qty") || String(b.packs), price: v("price").replace(/\.00$/, ""), delivery: v("delivery").replace(/\.00$/, "") || "0", invoice: v("invoice") || undefined, billId: b.id, shop: v("seller") || undefined, day: v("date") || undefined };
}

export function Check() {
  const ready = useHydrated();
  const { d } = useI18n(), t = d.inside.supply.check;
  if (!ready) return <><PageHead title={t.title} note={t.note} back={{ href: "/app/inputs", label: d.inside.supply.back }} /><Ghost h="26rem" /></>;
  return <Flow />;
}

function Flow() {
  const { d } = useI18n(), t = d.inside.supply.check, back = { href: "/app/inputs", label: d.inside.supply.back };
  const params = useSearchParams(), today = useToday();
  const bills = useBills(), fixed = useSupply((x) => x.bills), products = useProducts(), checks = useSupply((x) => x.checks);
  const kept = useSupply((x) => x.draft), asked = useDemo((x) => x.draftCheck);
  const start = (id: string | null) => { const b = bills.find((x) => x.id === id); return b ? fromBill(b, fixed[b.id]?.values, fixed[b.id]?.none ?? [], b.productId === "prd-herb-y") : null; };
  const pick = (id: string | null): Form | null => { const k = id === "pack" ? useSupply.getState().pack : null, p = k ? { id: "pack", packG: k.packG ?? 0, wet: k.wet } : products.find((x) => x.id === id); if (!p) return null; /* a pack read a moment ago is not in `products` yet */ return { ...BLANK, productId: p.id, ...sizeOf(p.packG, p.wet), mrp: k?.mrp ? rupeesOf(k.mrp) : "", expires: k?.expires ?? "" }; };
  const [form, setForm] = useState<Form | null>(() => start(params.get("bill") ?? params.get("sample")) ?? pick(params.get("product")));
  const [fresh, setFresh] = useState<string | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const past = checks.find((c) => c.id === params.get("past"));
  const change = (f: Form) => { setForm(f); useSupply.setState({ draft: f }); };

  usePageControl("inputs_check", (p) => {
    const b = typeof p.sampleDocId === "string" ? start(p.sampleDocId) : null, one = typeof p.productId === "string" ? pick(p.productId) ?? { ...BLANK, productId: p.productId === "prd-unknown" ? "other" : "" } : null;
    if (!b && !one) return;
    const kg = Number(p.qtyKg);
    setForm(b ?? { ...one!, ...(kg > 0 ? sizeOf(Math.round(kg * 1000), one!.unit === "ml" || one!.unit === "l") : {}), price: p.quoteInr ? String(p.quoteInr) : "" });
    if (params.get("past")) turnTo("/app/inputs/check", "replace");
  });

  if (params.get("past")) {
    if (!past) return <><PageHead title={t.title} back={back} /><Panel id="gone" title=""><Empty icon={ShieldCheck} title={d.inside.supply.shed.past.none} note={d.inside.supply.shed.past.noneNote}><ButtonLink href="/app/inputs/check">{d.inside.supply.shed.past.first}</ButtonLink></Empty></Panel></>;
    return <Answer key={past.id} c={past} fresh={fresh === past.id} fix={() => { change(past.form); setNote(null); turnTo("/app/inputs/check"); }} again={() => { setForm(null); turnTo("/app/inputs/check"); }} />;
  }
  if (form) return (
    <>
      <PageHead title={t.title} note={t.note} back={back} />
      <Steps names={t.steps} at={1} />
      <Figures form={form} set={change} note={note} low={bills.find((b) => b.id === form.billId)?.fields.filter((f) => f.confidence === "low" && fixed[form.billId!]?.values[f.key] === undefined).map((f) => f.key) ?? []} back={() => { setForm(null); setNote(null); if (params.size) turnTo("/app/inputs/check", "replace"); }}
        done={(c) => { keep("checks", (o) => [c, ...o].slice(0, 60)); useSupply.setState({ draft: null }); setFresh(c.id); turnTo(`/app/inputs/check?past=${c.id}`); }} />
    </>
  );
  const draft: Form | null = kept ?? (asked?.productId ? { ...BLANK, ...pick(asked.productId), ...(Number(asked.qtyKg) > 0 ? sizeOf(Math.round(Number(asked.qtyKg) * 1000), false) : {}), price: asked.quoteInr ?? "" } : null);
  const nameOf = (f: Form) => (f.productId === "other" ? f.other : products.find((p) => p.id === f.productId)?.name) || t.form.product;
  return (
    <>
      <PageHead title={t.title} note={t.note} back={back} />
      <Steps names={t.steps} at={0} />
      <div className={kit.grid}>
        <div className={`${desk.w7} ${kit.stack}`}>
          <Start today={today} type={() => setForm(BLANK)} read={(f, say2) => { change(f); setNote(say2); }} pick={pick} draft={draft} name={draft ? nameOf(draft) : ""} go={() => setForm(draft)} drop={() => { const undo = keep("draft", () => null), old = useDemo.getState().draftCheck; useDemo.getState().set("draftCheck", null); say(t.start.dropped, () => { undo(); useDemo.getState().set("draftCheck", old); }); }} />
          {bills.length > 0 && <Panel id="bills" title={t.start.bill} flush tools={<Badge tone="plain">{d.inside.supply.sample}</Badge>}><List label={t.start.bill}>{bills.filter((b) => fixed[b.id]?.state !== "rejected").map((b) => <Item key={b.id} icon={ReceiptText} title={d.inside.supply.names[b.productId] ?? b.fields[0]!.value} note={`${b.seller}, ${shortDay(b.date)}`} end={money(b.price + b.delivery)} onClick={() => { const f = start(b.id); if (f) change(f); }} />)}</List></Panel>}
        </div>
        <Panel id="seals" title={t.seals.title} note={t.seals.lead} className={desk.w5}><div className={s.asks}><Seals /></div></Panel>
      </div>
    </>
  );
}

function Start({ type, read, pick, today, draft, name, go, drop }: { type: () => void; read: (f: Form, note: string) => void; pick: (id: string) => Form | null; today: string; draft: Form | null; name: string; go: () => void; drop: () => void }) {
  const { d } = useI18n(), t = d.inside.supply.check, w = t.start;
  const cam = useRef<HTMLInputElement>(null), file = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false), [bad, setBad] = useState<string | null>(null);
  const take = async (f: File | undefined) => {
    if (!f) return;
    setBusy(true); setBad(null);
    try {
      const p = await prepare(f);
      URL.revokeObjectURL(p.previewUrl);
      const r = p.quality.ok ? await readPhoto(p) : null;
      // an answer that did not come from the live reader is a sample, never this farmer's pack
      const pack = r?.data && r.source?.id === "eye-live" ? packOf(r.data.answer, today) : null;
      if (pack) { useSupply.setState({ pack }); read({ ...pick("pack")!, ...(pack.packG ? {} : { size: "", unit: pack.wet ? "ml" : "g" }) }, pack.packG || pack.mrp ? t.readDone : t.readOnce); return; }
      setBad(!r ? t.readUnclear : r.uncertainty?.en === "busy" ? t.readBusy : r.data && r.source?.id === "eye-live" ? t.readNone : t.readFail);
    } catch { setBad(t.readFail); } finally { setBusy(false); }
  };
  return (
    <Panel id="start" title={t.steps[0]!} className={s.start}>
      {draft && <div className={s.draft}><span><strong>{fill(w.go, { name })}</strong><small>{w.goNote}</small></span><Button look="plain" onClick={drop}>{w.drop}</Button><Button icon={PencilLine} onClick={go}>{d.inside.supply.go}</Button></div>}
      <div className={s.ways} aria-busy={busy}>
        <button type="button" className={s.way} data-main="" disabled={busy} onClick={() => (matchMedia("(pointer: coarse)").matches ? cam : file).current?.click()}><Camera size={30} strokeWidth={1.6} aria-hidden="true" /><strong>{w.photo}</strong><small>{busy ? t.reading : w.photoNote}</small>{busy && <i aria-hidden="true" />}</button>
        <button type="button" className={s.way} disabled={busy} onClick={type}><Keyboard size={30} strokeWidth={1.6} aria-hidden="true" /><strong>{w.type}</strong><small>{w.typeNote}</small></button>
      </div>
      <Button look="plain" icon={ImageUp} disabled={busy} className={s.choose} onClick={() => file.current?.click()}>{w.choose}</Button>
      <p className="sr" role="status">{busy ? t.reading : ""}</p>
      {bad && <div role="alert"><Note tone="warn">{bad}</Note></div>}
      <input ref={cam} type="file" accept="image/*" capture="environment" hidden onChange={(e) => { void take(e.target.files?.[0]); e.target.value = ""; }} />
      <input ref={file} type="file" accept="image/*" hidden onChange={(e) => { void take(e.target.files?.[0]); e.target.value = ""; }} />
    </Panel>
  );
}

function Figures({ form: f, set, note, low, back, done }: { form: Form; set: (f: Form) => void; note: string | null; low: string[]; back: () => void; done: (c: Past) => void }) {
  const { d } = useI18n(), t = d.inside.supply.check, w = t.form;
  const today = useToday(), products = useProducts(), shed = useShed(), known = useKnown(f.productId), offers = useOffers(f.productId);
  const [tried, setTried] = useState(false);
  const box = useRef<HTMLFormElement>(null), sent = useRef(false);
  const p = products.find((x) => x.id === f.productId), { ask, needG, wrong } = readForm(f, p && p.id !== "pack" ? p.wet : undefined), mine = shed.find((x) => x.id === f.productId), wet = f.unit === "ml" || f.unit === "l";
  const seen = useTwin({ invoice: f.invoice, billId: f.billId, total: ask.price !== null && ask.delivery !== null ? ask.price + ask.delivery : null, day: f.day });
  const res = judge(known, ask, { shortG: mine ? mine.shortG : needG, today, offers, seen });
  const err = (k: keyof typeof wrong) => (tried && wrong[k] ? t.wrong[wrong[k]!] : undefined);
  const put = (x: Partial<Form>) => set({ ...f, ...x });
  const name = f.productId === "other" ? f.other.trim() : p?.name ?? "";
  const send = (e: React.FormEvent) => {
    e.preventDefault(); setTried(true);
    if (Object.keys(wrong).length) { requestAnimationFrame(() => box.current?.querySelector<HTMLElement>("[aria-invalid]")?.focus()); return; }
    if (sent.current) return; // the second of two quick taps
    sent.current = true;
    done({ id: uid("chk"), day: today, name, wet, answer: res.answer, form: f, seals: res.seals, buyingG: res.buyingG, total: res.total, perKg: res.perKg });
  };
  const hint = (k: string, usual?: string) => (low.includes(k) ? <span className={s.look}>{w.look}</span> : usual);
  return (
    <div className={kit.grid}>
      <form ref={box} className={`${desk.w7} ${s.form}`} onSubmit={send} noValidate>
        {note && <Note tone="info" icon={CircleCheck}>{note}</Note>}
        <Panel id="what" title={w.pack}>
          <div className={kit.form}>
            <Field label={w.product} error={err("product")}>{(a) => <Select {...a} value={f.productId} onChange={(e) => { const q = products.find((x) => x.id === e.target.value); put({ productId: e.target.value, ...(q && !f.size ? sizeOf(q.packG, q.wet) : q && q.wet !== wet ? { unit: ({ g: "ml", kg: "l", ml: "g", l: "kg" } as const)[f.unit] } : {}) }); }}><option value="" disabled>{w.choose}</option>{products.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}<option value="other">{w.other}</option></Select>}</Field>
            {f.productId === "other" && <Field label={w.otherName} error={err("other")}>{(a) => <Input {...a} value={f.other} maxLength={80} autoComplete="off" onChange={(e) => put({ other: e.target.value })} />}</Field>}
            <div className={`${kit.pair} ${s.top}`}>
              <Field label={w.size} error={err("size")} hint={hint("pack")}>{(a) => <span className={s.size}><Input {...a} inputMode="decimal" value={f.size} onChange={(e) => put({ size: e.target.value.replace(/[^\d.]/g, "").slice(0, 9) })} /><Select aria-label={w.size} value={f.unit} onChange={(e) => put({ unit: e.target.value as SizeUnit })}>{(["g", "kg", "ml", "l"] as const).map((u) => <option key={u} value={u}>{d.inside.supply.unitNames[u]}</option>)}</Select></span>}</Field>
              <Field label={w.packs} error={err("packs")} hint={hint("qty")}>{(a) => <Input {...a} inputMode="numeric" value={f.packs} onChange={(e) => put({ packs: e.target.value.replace(/\D/g, "").slice(0, 3) })} />}</Field>
            </div>
            {f.productId && !mine && <Field label={w.need} optional hint={w.needHint} error={err("need")}>{(a) => <Input {...a} inputMode="decimal" value={f.need} after={d.inside.supply.unitNames[f.unit]} onChange={(e) => put({ need: e.target.value.replace(/[^\d.]/g, "").slice(0, 9) })} />}</Field>}
          </div>
        </Panel>
        <Panel id="cost" title={w.money}>
          <div className={kit.form}>
            {!f.noPrice && <div className={`${kit.pair} ${s.top}`}>
              <Field label={w.price} error={err("price")} hint={hint("price", w.priceHint)}>{(a) => <Input {...a} before="₹" inputMode="decimal" value={f.price} onChange={(e) => put({ price: e.target.value.slice(0, 12) })} />}</Field>
              <Field label={w.delivery} error={err("delivery")} hint={hint("delivery", w.deliveryHint)}>{(a) => <Input {...a} before="₹" inputMode="decimal" value={f.delivery} onChange={(e) => put({ delivery: e.target.value.slice(0, 12) })} />}</Field>
            </div>}
            {res.perKg !== null && <p className={s.kilo} role="status">{fill(wet ? w.litre : w.kilo, { n: money(res.perKg) })}</p>}
            <Tick label={w.noPrice} note={f.noPrice ? w.noPriceNote : undefined} on={f.noPrice} set={(v) => put({ noPrice: v })} />
            <div className={`${kit.pair} ${s.top}`}>
              <Field label={w.mrp} optional error={err("mrp")} hint={w.mrpHint}>{(a) => <Input {...a} before="₹" inputMode="decimal" value={f.mrp} onChange={(e) => put({ mrp: e.target.value.slice(0, 12) })} />}</Field>
              <Field label={w.expires} optional error={err("expires")}>{(a) => <Input {...a} type="month" value={f.expires} onChange={(e) => put({ expires: e.target.value })} />}</Field>
            </div>
            {!f.noPrice && <div className={s.pay}><span aria-hidden="true">{w.pay}</span><Choice label={w.pay} on={f.credit ? "credit" : "cash"} set={(v) => put({ credit: v === "credit" })} items={[{ id: "cash", label: w.cash }, { id: "credit", label: w.credit }]} /></div>}
          </div>
          <div className={kit.foot}><Button big onClick={back}>{w.back}</Button><Button big look="main" type="submit" icon={ShieldCheck}>{w.check}</Button></div>
          <p className={s.keep}>{w.save}</p>
        </Panel>
      </form>
      <aside className={`${desk.w5} ${s.side}`}>
        <Panel id="after" title={t.after.shed} note={mine && res.buyingG ? tell(t.after.shedNow, { a: { g: mine.haveG }, b: { g: mine.haveG + res.buyingG } }, mine.wet) : mine ? d.inside.supply.shed.typeIt : t.soft}>
          {mine ? <After x={mine} addG={res.buyingG ?? 0} /> : <div className={s.none}><ShoppingBag size={34} strokeWidth={1.4} aria-hidden="true" /></div>}
        </Panel>
      </aside>
    </div>
  );
}

function After({ x, addG }: { x: ReturnType<typeof useShed>[number]; addG: number }) {
  const { d } = useI18n(), t = d.inside.supply.shed;
  return <div className={s.after}><div><Sack still kind={x.kind} needG={x.needG} line={Math.max(x.line, Math.ceil((x.haveG + x.comingG + addG) / 60))} haveG={x.haveG} comingG={x.comingG} addG={addG} /></div><ul className={desk.legend}><li><i data-kind="box" style={{ "--tone": "#157a4c" } as React.CSSProperties} />{t.have}</li>{x.comingG > 0 && <li><i data-kind="box" style={{ "--tone": "#9cc9b2" } as React.CSSProperties} />{t.coming}</li>}<li><i data-kind="box" style={{ "--tone": "#e3a11f" } as React.CSSProperties} />{t.adds}</li><li>{fill(t.line, { n: weight(x.line, x.wet) })}</li></ul></div>;
}

function Answer({ c, fresh, fix, again }: { c: Past; fresh: boolean; fix: () => void; again: () => void }) {
  const { d } = useI18n(), t = d.inside.supply.check, w = t.answers[c.answer]!;
  const router = useRouter(), today = useToday();
  const shed = useShed(), offers = useOffers(c.form.productId), mine = shed.find((x) => x.id === c.form.productId);
  const first = c.seals.find((x) => ({ BLOCKED_RESTRICTION: x.state === "stop" && x.id === "rules", UNKNOWN_IDENTITY: x.id === "product", INSUFFICIENT_EVIDENCE: x.state === "open", REVIEW_REQUIRED: x.state === "look" && x.why !== "enough" && x.why !== "seen", PRICE_ALERT: x.id === "price", POTENTIALLY_DUPLICATE: x.id === "need" } as Record<string, boolean>)[c.answer]);
  const title = first && t.titles[first.why] ? tell(t.titles[first.why]!, first.v, c.wet) : w.title;
  const tone = c.answer === "PASS_CHECKS" ? "good" : c.answer === "BLOCKED_RESTRICTION" || c.answer === "UNKNOWN_IDENTITY" ? "bad" : c.answer === "INSUFFICIENT_EVIDENCE" ? "plain" : "warn";
  const free = !["BLOCKED_RESTRICTION", "UNKNOWN_IDENTITY", "INSUFFICIENT_EVIDENCE"].includes(c.answer) && c.total !== null && c.buyingG !== null;
  const lonely = c.seals.some((x) => x.why === "lonely");
  const bought = () => {
    const undoShed = !mine ? null : mine.own ? keep("own", (o) => o.map((k) => (k.id === mine.id ? { ...k, haveG: k.haveG + c.buyingG!, day: today } : k))) : keep("counts", (o) => ({ ...o, [mine.id]: { haveG: mine.haveG + c.buyingG!, needG: mine.needG, day: today } }));
    keep("checks", (o) => o.map((k) => (k.id === c.id ? { ...k, bought: true } : k)));
    if (mine) say(fill(t.bought, { n: weight(c.buyingG!, c.wet) }), () => { undoShed?.(); keep("checks", (o) => o.map((k) => (k.id === c.id ? { ...k, bought: false } : k))); });
    const q = new URLSearchParams({ kind: "expense", category: "inputs", amount: rupeesOf(c.total!), date: c.form.day ?? today, desc: [`${c.name}, ${weight(c.buyingG!, c.wet)}`, c.form.invoice ? `bill ${c.form.invoice}` : ""].filter(Boolean).join(", ").replaceAll("\u00a0", " "), ...(c.form.shop ? { vendor: c.form.shop } : {}), ...(c.form.credit ? { due: addDays(today, 30) } : {}) }); // bought on credit is not paid: a month is the usual guess, and the next page asks
    router.push(`/app/money/entries/new?${q}`);
  };
  const slip = () => {
    const n = Number(c.form.packs) || 1, price = parseRupees(c.form.price) ?? 0;
    const id = makeSlip({ day: today, from: "check", href: `/app/inputs/check?past=${c.id}`, productId: c.form.productId, name: c.name, wet: c.wet, shop: c.form.shop ?? "", packG: Math.round(c.buyingG! / n), packs: n, goods: price, delivery: c.total! - price, until: null, credit: c.form.credit, terms: "", open: c.seals.filter((x) => x.state !== "good").map((x) => x.why) });
    say(t.slipMade); router.push(`/app/actions/${id}`);
  };
  const rows = c.perKg === null ? [] : [{ shop: c.form.shop || t.after.mine, perKg: c.perKg, me: true }, ...offers.map((o) => ({ ...o, me: false }))].sort((a, b) => a.perKg - b.perKg).slice(0, 6);
  const top = Math.max(0, ...rows.map((r) => r.perKg)), line = [10, 20, 50, 100, 200, 500, 1000, 2000, 5000, 10_000, 20_000, 50_000, 100_000].find((u) => top / u <= 56) ?? 500_000;
  return (
    <>
      <PageHead title={title} note={w.note} back={{ href: "/app/inputs", label: d.inside.supply.back }} />
      <section className={s.answer} data-tone={tone} aria-label={w.short}>
        <header><Badge tone={tone}>{w.short}</Badge><strong>{c.buyingG ? `${c.name}, ${weight(c.buyingG, c.wet)}` : c.name}</strong>{c.total !== null && <strong>{money(c.total)}</strong>}<span>{fill(t.checkedOn, { day: shortDay(c.day) })}</span></header>
        <Seals seals={c.seals} wet={c.wet} fresh={fresh} />
        <footer>
          {free ? <><Button big look="main" icon={ClipboardCheck} onClick={slip}>{t.do.slip}</Button>{/* it stays in its place, or the second of two quick taps lands on the next button */}<Button big icon={ShoppingBag} disabled={c.bought} onClick={bought}>{t.do.bought}</Button></> : c.answer === "INSUFFICIENT_EVIDENCE" ? (lonely ? <ButtonLink big look="main" icon={Store} href={`/app/inputs/quotes?product=${c.form.productId}&add=1`}>{t.do.price}</ButtonLink> : <Button big look="main" icon={PencilLine} onClick={fix}>{t.do.fix}</Button>) : <Button big look="main" icon={RotateCcw} onClick={again}>{t.do.again}</Button>}
          {(free || lonely) && <Button big look="plain" onClick={fix}>{t.do.fix}</Button>}
          {(free || c.answer === "INSUFFICIENT_EVIDENCE") && <Button big look="plain" onClick={again}>{t.do.again}</Button>}
          {!fresh && <Button big look="plain" icon={Trash2} onClick={() => { const undo = keep("checks", (o) => o.filter((k) => k.id !== c.id)); router.push("/app/inputs"); say(d.inside.supply.shed.past.wiped, undo); }}>{d.inside.supply.shed.past.wipe}</Button>}
        </footer>
        <p className={s.limit}>{t.limit}</p>
      </section>
      <div className={`${kit.grid} ${s.more}`}>
        {rows.length > 0 && <Panel id="shops" title={c.wet ? t.after.priceWet : t.after.price} note={rows.length === 1 ? t.after.noOffers : undefined} className={mine && !c.bought ? desk.w7 : desk.w12}>
          <ul className={s.bars}>{rows.map((r, i) => <li key={i} data-me={r.me || undefined}><span>{r.shop}</span><Lined n={Math.max(1, top / line)} fills={[{ from: 0, to: r.perKg / line, tone: r.me ? "#d9820f" : "#86bd9f" }]} /><strong>{money(r.perKg)}</strong></li>)}</ul>
          <ul className={desk.legend}><li><IndianRupee size={14} aria-hidden="true" />{fill(t.after.line, { n: money(line) })}</li></ul>
        </Panel>}
        {mine && !c.bought && c.buyingG !== null && <Panel id="after" title={t.after.shed} note={tell(t.after.shedNow, { a: { g: mine.haveG }, b: { g: mine.haveG + c.buyingG } }, mine.wet)} className={rows.length ? desk.w5 : desk.w12}><After x={mine} addG={c.buyingG} /></Panel>}
      </div>
    </>
  );
}
