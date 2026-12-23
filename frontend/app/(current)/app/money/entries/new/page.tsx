"use client";
import { useReportingSeason, sampleSelection, useCatalog } from "@/lib/data";
import { useRouter, useSearchParams } from "next/navigation";
import { Suspense, useEffect, useRef, useState } from "react";
import { ArrowLeft, FileUp, Paperclip, X } from "lucide-react";
import { PageHeader } from "@/components/layout/PageHeader";
import { useI18n, fmt } from "@/lib/i18n";
import { useDemo, useHydrated } from "@/lib/store";
import { parseRupees, formatMoney, formatDate, DEMO_NOW } from "@/lib/format";
import type { LedgerEntry } from "@/lib/demo/types";
import { Notice } from "@/components/ui/primitives";
import { Reveal, TactileButton } from "@/components/ui/MotionPrimitives";
import { usePageControl } from "@/lib/assistant/store";

const TODAY = DEMO_NOW.toISOString().slice(0, 10);
const MAX_FILE = 5 * 1024 * 1024;
const OK_TYPES = ["image/jpeg", "image/png", "application/pdf"];

function EntryForm() {
  const hydrated = useHydrated();
  const { d } = useI18n();
  if (!hydrated) return <div className="wrap"><p className="meta">{d.common.loading}</p></div>;
  return <EntryFormInner />;
}

function EntryFormInner() {
  const { COST_CATEGORIES } = useCatalog();
  const { d, locale } = useI18n();
  const router = useRouter();
  const params = useSearchParams();
  const st = useDemo();
  const draftEntry = st.draftEntry;
  const hasParams = params.has("kind") || params.has("amount") || params.has("desc") || params.has("receipt") || params.has("vendor") || params.has("category");

  const initKind: "expense" | "sale" = params.get("kind") === "sale" ? "sale" : params.get("kind") === "expense" ? "expense" : (draftEntry?.kind ?? "expense");
  const [kind, setKind] = useState<"expense" | "sale">(initKind);
  const [category, setCategory] = useState<string>(params.get("category") ?? (initKind === "sale" ? "sale" : (draftEntry?.category ?? "inputs")));
  const [amount, setAmount] = useState(params.get("amount") ?? draftEntry?.amount ?? "");
  const [qty, setQty] = useState(params.get("qty") ?? "");
  const [unit, setUnit] = useState(params.get("unit") ?? "kg");
  const [vendor, setVendor] = useState(params.get("vendor") ?? draftEntry?.vendor ?? "");
  const [date, setDate] = useState(params.get("date") ?? draftEntry?.date ?? TODAY);
  const [desc, setDesc] = useState(params.get("desc") ?? draftEntry?.note ?? "");
  const [proofFile, setProofFile] = useState<string>(params.get("receipt") ? "Sample receipt (attached)" : (draftEntry?.proofFile ?? ""));
  const [proof, setProof] = useState<"reported" | "verified-receipt">(params.get("receipt") || draftEntry?.proofFile ? "verified-receipt" : "reported");
  const [filePreview, setFilePreview] = useState<{ url: string | null; name: string } | null>(null);
  const [fileErr, setFileErr] = useState("");
  const [draftSavedAt, setDraftSavedAt] = useState<string | null>(null);
  const [step, setStep] = useState<"edit" | "review">("edit");
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [dupAck, setDupAck] = useState(false);
  const [busy, setBusy] = useState(false);
  const [posted, setPosted] = useState(false);
  const summary = useRef<HTMLDivElement>(null);
  const reviewHead = useRef<HTMLHeadingElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const urlRef = useRef<string | null>(null);

  usePageControl("entry_new", (patch) => {
    if (patch.kind === "expense" || patch.kind === "sale") {
      setKind(patch.kind);
      if (typeof patch.category !== "string") {
        setCategory(patch.kind === "sale" ? "sale" : "inputs");
      }
    }
    if (typeof patch.category === "string") setCategory(patch.category);
    if (patch.amount !== undefined && patch.amount !== null) setAmount(String(patch.amount));
    if (typeof patch.vendor === "string") setVendor(patch.vendor);
    if (typeof patch.date === "string" && /^\d{4}-\d{2}-\d{2}$/.test(patch.date)) setDate(patch.date);
    if (typeof patch.note === "string") setDesc(patch.note);
  });

  useEffect(() => () => { if (urlRef.current) URL.revokeObjectURL(urlRef.current); }, []);

  const reportSeason = useReportingSeason();
  const paise = parseRupees(amount);
  const seasonId = st.seasonId || reportSeason || sampleSelection().seasonId;
  const duplicate = paise !== null && st.ledger.some((x) => x.date === date && x.amount === paise && x.kind === kind && x.status === "posted");

  const onReceiptFile = (f: File | undefined) => {
    setFileErr("");
    if (urlRef.current) { URL.revokeObjectURL(urlRef.current); urlRef.current = null; }
    if (!f) { setFilePreview(null); return; }
    if (f.size > MAX_FILE) { setFileErr(d.inputs.docs.fileTooBig); return; }
    if (!OK_TYPES.includes(f.type)) { setFileErr(d.inputs.docs.fileType); return; }
    const url = f.type.startsWith("image/") ? URL.createObjectURL(f) : null;
    urlRef.current = url;
    setFilePreview({ url, name: f.name.slice(0, 80) });
    setProofFile(f.name.slice(0, 80));
    setProof("verified-receipt");
  };

  const detachProof = () => {
    if (urlRef.current) { URL.revokeObjectURL(urlRef.current); urlRef.current = null; }
    if (fileInputRef.current) fileInputRef.current.value = "";
    setFilePreview(null);
    setFileErr("");
    setProofFile("");
    setProof("reported");
  };

  const saveDraft = () => {
    setErrors({});
    st.set("draftEntry", {
      kind,
      category,
      amount,
      vendor: vendor.trim() || undefined,
      date,
      note: desc,
      proofFile: proofFile || undefined,
    });
    setDraftSavedAt(new Date().toLocaleTimeString("en-IN", { hour12: false }));
  };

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
      counterparty: vendor.trim() ? { en: vendor.trim().slice(0, 80) } : undefined,
    };
    st.addLedger(entry); // idempotent by id → double clicks cannot double-post
    st.set("draftEntry", null);
    setPosted(true);
    setTimeout(() => router.push("/app/money/ledger"), 900);
  };

  if (posted) return <div className="wrap"><Notice tone="ok" title={d.money.entry.posted} action={<TactileButton variant="secondary" href="/app/money/ledger">{d.money.viewLedger}</TactileButton>} /></div>;

  return (
    <div className="wrap form-col">
      {step === "edit" ? (
        <Reveal>
          <form noValidate onSubmit={(e) => { e.preventDefault(); if (validate()) { setStep("review"); requestAnimationFrame(() => reviewHead.current?.focus()); } }} className="stack">
            {draftEntry && !hasParams && (
              <Notice tone="info" title="Draft loaded from device" action={<TactileButton variant="quiet" size="sm" onClick={() => { st.set("draftEntry", null); setAmount(""); setVendor(""); setDesc(""); setDate(TODAY); detachProof(); }}>Discard draft</TactileButton>}>
                Review or edit your saved entry details below.
              </Notice>
            )}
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
              <span id="amt-h" className="meta num">{paise !== null && paise > 0 ? `${d.money.entry.amountWords} ${formatMoney(paise, locale, { exact: true })}` : "₹"}</span>
              {errors.amount && <span className="field-err">{errors.amount}</span>}</label>
            <div className="form-grid">
              <label className="fld"><span className="label">{d.money.entry.qty} <span className="meta">({d.common.optional})</span></span><input className="input num" inputMode="decimal" value={qty} onChange={(e) => setQty(e.target.value.replace(/[^0-9.]/g, "").slice(0, 8))} /></label>
              <label className="fld"><span className="label">{d.money.entry.unit}</span><select className="select" value={unit} onChange={(e) => setUnit(e.target.value)}>{["kg", "g", "quintal", "L", "bag", "day"].map((u) => <option key={u}>{u}</option>)}</select></label>
            </div>
            <div className="form-grid">
              <label className="fld"><span className="label">{d.money.entry.date}</span><input id="f-date" type="date" className="input" max={TODAY} value={date} onChange={(e) => setDate(e.target.value)} aria-invalid={!!errors.date} />{errors.date && <span className="field-err">{errors.date}</span>}</label>
              <label className="fld"><span className="label">Seller / Buyer <span className="meta">({d.common.optional})</span></span><input className="input" value={vendor} maxLength={80} placeholder="e.g. Sample agri store" onChange={(e) => setVendor(e.target.value)} /></label>
            </div>
            <label className="fld"><span className="label">{d.money.entry.desc}</span><input id="f-desc" className="input" value={desc} maxLength={140} onChange={(e) => setDesc(e.target.value)} aria-invalid={!!errors.desc} />{errors.desc && <span className="field-err">{errors.desc}</span>}</label>
            <div className="surface surface-pad stack" style={{ gap: 10 }}>
              <p className="label" style={{ margin: 0 }}>{d.money.entry.proof}</p>
              <input ref={fileInputRef} type="file" aria-label="Upload receipt file" accept="image/jpeg,image/png,application/pdf" className="sr-only" onChange={(e) => onReceiptFile(e.target.files?.[0])} />
              <div className="form-actions">
                <TactileButton variant="secondary" size="sm" onClick={() => fileInputRef.current?.click()}>
                  <span style={{ display: "inline-flex", alignItems: "center", gap: 6 }}><FileUp aria-hidden />Upload receipt file</span>
                </TactileButton>
                <TactileButton variant="quiet" size="sm" onClick={() => { setFilePreview(null); setFileErr(""); setProofFile("Sample receipt (SA-4471)"); setProof("verified-receipt"); }}>
                  <span style={{ display: "inline-flex", alignItems: "center", gap: 6 }}><Paperclip aria-hidden />{d.money.entry.attach}</span>
                </TactileButton>
              </div>
              {fileErr && <p role="alert" className="field-err" style={{ margin: 0 }}>{fileErr}</p>}
              {proof === "verified-receipt" && (
                <div className="stack" style={{ gap: 8 }}>
                  <p className="meta" style={{ margin: 0, display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
                    <span><b>{proofFile || d.money.entry.attached}</b></span>
                    <TactileButton variant="quiet" size="sm" onClick={detachProof}>
                      <span style={{ display: "inline-flex", alignItems: "center", gap: 4 }}><X aria-hidden width={14} />{d.common.clear}</span>
                    </TactileButton>
                  </p>
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  {filePreview?.url && <img src={filePreview.url} alt={filePreview.name} style={{ maxHeight: 220, width: "auto", borderRadius: 12, border: "1px solid var(--border)" }} />}
                </div>
              )}
            </div>
            {draftSavedAt && (
              <p role="status" className="notice notice-ok" style={{ margin: 0 }}>
                {d.money.entry.draftSaved} <span className="num">({draftSavedAt})</span>
              </p>
            )}
            <div className="sticky-foot form-actions">
              <TactileButton type="submit" variant="primary" tactical>{d.money.entry.review}</TactileButton>
              <TactileButton variant="secondary" onClick={saveDraft}>{d.common.saveDraft}</TactileButton>
              <TactileButton variant="quiet" href="/app/money">{d.common.cancel}</TactileButton>
            </div>
          </form>
        </Reveal>
      ) : (
        <Reveal>
          <section className="stack" aria-labelledby="rv-h">
            <h2 id="rv-h" ref={reviewHead} tabIndex={-1} className="sh-t">{d.money.entry.reviewTitle}</h2>
            <div className="surface surface-pad">
              <p className="kpi num" style={{ fontSize: 36 }}>{formatMoney(paise ?? 0, locale, { exact: true })}</p>
              <dl className="kv">
                <dt>{d.money.entry.kind}</dt><dd>{d.money.kinds[kind]} · {d.money.actual}</dd>
                <dt>{d.money.entry.category}</dt><dd>{d.money.categories[category as keyof typeof d.money.categories]}</dd>
                {qty && <><dt>{d.money.entry.qty}</dt><dd className="num">{qty} {unit}</dd></>}
                {vendor.trim() && <><dt>{d.common.source}</dt><dd>{vendor.trim()}</dd></>}
                <dt>{d.money.entry.date}</dt><dd className="num">{formatDate(date, locale)}</dd>
                <dt>{d.money.entry.desc}</dt><dd>{desc}</dd>
                <dt>{d.money.entry.proof}</dt><dd>{d.money.proof[proof]}{proofFile ? ` (${proofFile})` : ""}</dd>
              </dl>
            </div>
            {duplicate && <Notice tone="warn" title={d.money.entry.duplicate}><label className="check"><input type="checkbox" checked={dupAck} onChange={(e) => setDupAck(e.target.checked)} /><span>{d.money.entry.postAnyway}</span></label></Notice>}
            <p className="meta">{d.common.noRealTransactions}</p>
            <div className="sticky-foot form-actions">
              <TactileButton variant="primary" tactical onClick={post} busy={busy} disabled={busy || (duplicate && !dupAck)}>{d.money.entry.confirm}</TactileButton>
              <TactileButton variant="secondary" onClick={() => setStep("edit")}>
                <span style={{ display: "inline-flex", alignItems: "center", gap: 6 }}><ArrowLeft aria-hidden />{d.money.entry.edit}</span>
              </TactileButton>
            </div>
          </section>
        </Reveal>
      )}
    </div>
  );
}

export default function NewEntry() {
  return (<><PageHeader /><Suspense><EntryForm /></Suspense></>);
}
