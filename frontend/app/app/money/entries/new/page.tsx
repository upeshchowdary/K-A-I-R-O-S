"use client";
import Link from "next/link";
import { sampleSelection, useCatalog } from "@/lib/data";
import { useRouter, useSearchParams } from "next/navigation";
import { Suspense, useRef, useState } from "react";
import { ArrowLeft, Paperclip } from "lucide-react";
import { PageHeader } from "@/components/layout/PageHeader";
import { useI18n, fmt } from "@/lib/i18n";
import { useDemo } from "@/lib/store";
import { parseRupees, formatMoney, formatDate, DEMO_NOW, type Paise } from "@/lib/format";
import type { LedgerEntry } from "@/lib/demo/types";
import { Notice } from "@/components/ui/primitives";

const TODAY = DEMO_NOW.toISOString().slice(0, 10);

function EntryForm() {
  const { COST_CATEGORIES } = useCatalog();
  const { d, locale } = useI18n();
  const router = useRouter();
  const params = useSearchParams();
  const st = useDemo();
  const [kind, setKind] = useState<"expense" | "sale">(params.get("kind") === "sale" ? "sale" : "expense");
  const [category, setCategory] = useState<string>(kind === "sale" ? "sale" : "inputs");
  const [amount, setAmount] = useState(params.get("amount") ?? "");
  const [qty, setQty] = useState(params.get("qty") ?? "");
  const [unit, setUnit] = useState(params.get("unit") ?? "kg");
  const [date, setDate] = useState(TODAY);
  const [desc, setDesc] = useState(params.get("desc") ?? "");
  const [proof, setProof] = useState<"reported" | "verified-receipt">(params.get("receipt") ? "verified-receipt" : "reported");
  const [step, setStep] = useState<"edit" | "review">("edit");
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [dupAck, setDupAck] = useState(false);
  const [busy, setBusy] = useState(false);
  const [posted, setPosted] = useState(false);
  const summary = useRef<HTMLDivElement>(null);
  const reviewHead = useRef<HTMLHeadingElement>(null);
  const paise = parseRupees(amount);
  const seasonId = st.seasonId || sampleSelection().seasonId;
  const duplicate = paise !== null && st.ledger.some((x) => x.date === date && x.amount === paise && x.kind === kind && x.status === "posted");

  const validate = () => {
    const e: Record<string, string> = {};
    if (paise === null || paise <= 0) e.amount = d.money.entry.errAmount;
    if (date > TODAY) e.date = d.money.entry.errDate;
    if (!desc.trim()) e.desc = d.money.entry.errDesc;
    setErrors(e);
    if (Object.keys(e).length) { requestAnimationFrame(() => summary.current?.focus()); return false; }
    return true;
  };
  const post = () => {
    if (busy || paise === null) return;
    if (duplicate && !dupAck) return;
    setBusy(true);
    const entry: LedgerEntry = {
      id: `led-local-${date}-${paise}-${kind}-${desc.trim().slice(0, 16).replace(/\W+/g, "")}`,
      seasonId, date, kind, basis: "actual", category, amount: paise, qty: qty ? Number(qty) : undefined, unit: qty ? unit : undefined,
      proof, status: "posted", description: { en: desc.trim().slice(0, 140) },
    };
    st.addLedger(entry); // idempotent by id → double clicks cannot double-post
    setPosted(true);
    setTimeout(() => router.push("/app/money/ledger"), 900);
  };

  if (posted) return <div className="wrap"><Notice tone="ok" title={d.money.entry.posted} action={<Link className="btn btn-secondary" href="/app/money/ledger">{d.money.viewLedger}</Link>} /></div>;

  return (
    <div className="wrap form-col">
      {step === "edit" ? (
        <form noValidate onSubmit={(e) => { e.preventDefault(); if (validate()) { setStep("review"); requestAnimationFrame(() => reviewHead.current?.focus()); } }} className="stack">
          {Object.keys(errors).length > 0 && (
            <div ref={summary} tabIndex={-1} className="notice notice-bad" role="alert">
              <div><p className="notice-title">{fmt(d.money.entry.errorSummary, { n: Object.keys(errors).length })}</p>
                <ul style={{ margin: "4px 0 0", paddingLeft: 18 }}>{Object.entries(errors).map(([k, v]) => <li key={k}><a className="link" href={`#f-${k}`}>{v}</a></li>)}</ul></div>
            </div>
          )}
          <fieldset className="onb-fs"><legend className="label">{d.money.entry.kind}</legend>
            <div className="seg">{(["expense", "sale"] as const).map((k) => <label key={k} className="seg-opt"><input type="radio" name="kind" checked={kind === k} onChange={() => { setKind(k); setCategory(k === "sale" ? "sale" : "inputs"); }} /><span>{d.money.kinds[k]}</span></label>)}</div>
          </fieldset>
          {kind === "expense" && (
            <label className="fld"><span className="label">{d.money.entry.category}</span>
              <select className="select" value={category} onChange={(e) => setCategory(e.target.value)}>{COST_CATEGORIES.map((c) => <option key={c} value={c}>{d.money.categories[c]}</option>)}</select></label>
          )}
          <label className="fld"><span className="label">{d.money.entry.amount}</span>
            <input id="f-amount" className="input num" inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value.slice(0, 14))} aria-invalid={!!errors.amount} aria-describedby="amt-h" placeholder="0.00" />
            <span id="amt-h" className="meta">{paise !== null && paise > 0 ? `${d.money.entry.amountWords} ${formatMoney(paise, locale, { exact: true })}` : "₹"}</span>
            {errors.amount && <span className="field-err">{errors.amount}</span>}</label>
          <div className="form-grid">
            <label className="fld"><span className="label">{d.money.entry.qty} <span className="meta">({d.common.optional})</span></span><input className="input num" inputMode="decimal" value={qty} onChange={(e) => setQty(e.target.value.replace(/[^0-9.]/g, "").slice(0, 8))} /></label>
            <label className="fld"><span className="label">{d.money.entry.unit}</span><select className="select" value={unit} onChange={(e) => setUnit(e.target.value)}>{["kg", "g", "quintal", "L", "bag", "day"].map((u) => <option key={u}>{u}</option>)}</select></label>
          </div>
          <label className="fld"><span className="label">{d.money.entry.date}</span><input id="f-date" type="date" className="input" max={TODAY} value={date} onChange={(e) => setDate(e.target.value)} aria-invalid={!!errors.date} />{errors.date && <span className="field-err">{errors.date}</span>}</label>
          <label className="fld"><span className="label">{d.money.entry.desc}</span><input id="f-desc" className="input" value={desc} maxLength={140} onChange={(e) => setDesc(e.target.value)} aria-invalid={!!errors.desc} />{errors.desc && <span className="field-err">{errors.desc}</span>}</label>
          <div>
            <p className="label">{d.money.entry.proof}</p>
            {proof === "verified-receipt" ? <p className="meta">{d.money.entry.attached}</p>
              : <button type="button" className="btn btn-quiet btn-sm" onClick={() => setProof("verified-receipt")}><Paperclip aria-hidden />{d.money.entry.attach}</button>}
          </div>
          <div className="sticky-foot form-actions">
            <button type="submit" className="btn btn-primary">{d.money.entry.review}</button>
            <button type="button" className="btn btn-secondary" onClick={() => setErrors({})}>{d.common.saveDraft}</button>
            <Link className="btn btn-quiet" href="/app/money">{d.common.cancel}</Link>
          </div>
        </form>
      ) : (
        <section className="stack" aria-labelledby="rv-h">
          <h2 id="rv-h" ref={reviewHead} tabIndex={-1} className="sh-t">{d.money.entry.reviewTitle}</h2>
          <div className="surface surface-pad">
            <p className="kpi" style={{ fontSize: 36 }}>{formatMoney(paise ?? 0, locale, { exact: true })}</p>
            <dl className="kv">
              <dt>{d.money.entry.kind}</dt><dd>{d.money.kinds[kind]} · {d.money.actual}</dd>
              <dt>{d.money.entry.category}</dt><dd>{d.money.categories[category as keyof typeof d.money.categories]}</dd>
              {qty && <><dt>{d.money.entry.qty}</dt><dd>{qty} {unit}</dd></>}
              <dt>{d.money.entry.date}</dt><dd>{formatDate(date, locale)}</dd>
              <dt>{d.money.entry.desc}</dt><dd>{desc}</dd>
              <dt>{d.money.entry.proof}</dt><dd>{d.money.proof[proof]}</dd>
            </dl>
          </div>
          {duplicate && <Notice tone="warn" title={d.money.entry.duplicate}><label className="check"><input type="checkbox" checked={dupAck} onChange={(e) => setDupAck(e.target.checked)} /><span>{d.money.entry.postAnyway}</span></label></Notice>}
          <p className="meta">{d.common.noRealTransactions}</p>
          <div className="sticky-foot form-actions">
            <button type="button" className="btn btn-primary" onClick={post} disabled={busy || (duplicate && !dupAck)} aria-busy={busy}>{d.money.entry.confirm}</button>
            <button type="button" className="btn btn-secondary" onClick={() => setStep("edit")}><ArrowLeft aria-hidden />{d.money.entry.edit}</button>
          </div>
        </section>
      )}
    </div>
  );
}

export default function NewEntry() {
  return (<><PageHeader /><Suspense><EntryForm /></Suspense></>);
}
