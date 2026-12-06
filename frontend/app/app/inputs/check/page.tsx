"use client";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { Suspense, useMemo, useRef, useState } from "react";
import { ArrowLeft, ArrowRight, Check, ShieldAlert } from "lucide-react";
import { PageHeader } from "@/components/layout/PageHeader";
import { useI18n } from "@/lib/i18n";
import { useCatalog, type SampleDoc } from "@/lib/data";
import { useDemo } from "@/lib/store";
import { lt } from "@/lib/demo/types";
import { formatMoney, formatNumber, parseRupees, type Paise } from "@/lib/format";
import { Money, Notice, Status, SectionHead, Evidence, DisabledReason } from "@/components/ui/primitives";
import { SyntheticDoc } from "@/components/features/inputs";

type Draft = { productId: string; packG: string; packs: string; price: string; delivery: string; invoice?: string; duplicateOf?: string; docId?: string };
const fromDoc = (doc: SampleDoc): Draft => ({ productId: doc.productId, packG: doc.packG ? String(doc.packG) : "", packs: String(doc.packs), price: (doc.price / 100).toFixed(2), delivery: (doc.delivery / 100).toFixed(2), invoice: doc.invoice, duplicateOf: doc.duplicateOf, docId: doc.id });

function CheckFlow() {
  const { PRODUCTS, SAMPLE_DOCS, INVENTORY, QUOTES, SRC, checkPurchase, deliveredPerKg, additionalNeedG } = useCatalog();
  const { d, locale } = useI18n();
  const params = useSearchParams();
  const router = useRouter();
  const ledger = useDemo((s) => s.ledger);
  const initial = SAMPLE_DOCS.find((x) => x.id === params.get("sample"));
  const [step, setStep] = useState(initial ? 1 : 0);
  const [draft, setDraft] = useState<Draft | null>(initial ? fromDoc(initial) : null);
  const [confirmed, setConfirmed] = useState(false);
  const [saved, setSaved] = useState(false);
  const [err, setErr] = useState("");
  const head = useRef<HTMLHeadingElement>(null);
  const steps = d.inputs.check.steps;
  const doc = SAMPLE_DOCS.find((x) => x.id === draft?.docId);
  const product = PRODUCTS.find((p) => p.id === draft?.productId);
  const inv = INVENTORY.find((i) => i.productId === draft?.productId);
  const go = (n: number) => { setStep(n); requestAnimationFrame(() => head.current?.focus()); };

  const input = useMemo(() => draft && {
    productId: draft.productId, packG: Number(draft.packG) || 0, packs: Number(draft.packs) || 0,
    price: (parseRupees(draft.price) ?? 0) as Paise, delivery: (parseRupees(draft.delivery) ?? 0) as Paise, invoice: draft.invoice, duplicateOf: draft.duplicateOf,
  }, [draft]);
  const res = useMemo(() => input && checkPurchase(input, ledger.map((x) => x.id)), [input, ledger, checkPurchase]);
  const blocking = res?.verdicts.some((v) => v === "UNKNOWN_IDENTITY" || v === "BLOCKED_RESTRICTION" || v === "INSUFFICIENT_EVIDENCE" || v === "POSSIBLE_DUPLICATE");
  const tone = (v: string) => (v === "PASS_CHECKS" ? "ok" : v === "PRICE_ALERT" || v === "NOT_NEEDED" ? "warn" : "bad") as "ok" | "warn" | "bad";
  const kg = (g: number) => `${formatNumber(g / 1000, locale, 3)} kg`;

  const nextFromConfirm = () => {
    if (!draft) return;
    if (!(Number(draft.packG) > 0) && product?.registration === "verified-sample") { setErr(d.inputs.check.errWeight); return; }
    setErr(""); go(2);
  };

  return (
    <div className="wrap stack">
      <ol className="stepper" aria-label={steps.join(", ")}>
        {steps.map((s, i) => <li key={s} data-state={i < step ? "done" : i === step ? "current" : "todo"} aria-current={i === step ? "step" : undefined}><span className="stepper-n">{i < step ? <Check aria-hidden width={14} /> : i + 1}</span><span className="stepper-l">{s}</span></li>)}
      </ol>
      <h2 ref={head} tabIndex={-1} className="sh-t" style={{ outline: "none" }}>{steps[step]}</h2>

      {step === 0 && (
        <div className="grid-2">
          <section className="surface surface-pad">
            <SectionHead title={d.inputs.check.chooseSample} />
            <ul className="row-list">{SAMPLE_DOCS.map((x) => <li key={x.id}><button type="button" className="row-item map-li" onClick={() => { setDraft(fromDoc(x)); setConfirmed(false); go(1); }}>{lt(x.title, locale)}<ArrowRight aria-hidden width={18} style={{ marginLeft: "auto" }} /></button></li>)}</ul>
          </section>
          <section className="surface surface-pad">
            <SectionHead title={d.inputs.check.manual} />
            <p className="meta">{d.inputs.check.manualNote}</p>
            <button type="button" className="btn btn-secondary" onClick={() => { setDraft({ productId: PRODUCTS[0]!.id, packG: "", packs: "1", price: "", delivery: "0" }); setConfirmed(false); go(1); }}>{d.inputs.check.manual}</button>
          </section>
        </div>
      )}

      {step === 1 && draft && (
        <div className="grid-2">
          {doc ? <SyntheticDoc doc={doc} highlight={doc.fields.filter((f) => f.confidence === "low").map((f) => f.key)} /> : <Notice tone="info" title={d.inputs.check.manualNote} />}
          <section className="surface surface-pad stack">
            <p className="meta" style={{ margin: 0 }}>{d.inputs.check.confirmBody}</p>
            <label className="fld"><span className="label">{d.inputs.product}</span>
              <select className="select" value={draft.productId} onChange={(e) => setDraft({ ...draft, productId: e.target.value })} disabled={!!doc}>{PRODUCTS.map((p) => <option key={p.id} value={p.id}>{lt(p.name, locale)}</option>)}</select></label>
            {doc?.fields.filter((f) => f.confidence === "low").map((f) => <Notice key={f.key} tone="warn" title={`${d.inputs.check.check}: ${d.inputs.docs.fields[f.key]}`}>{lt(f.note, locale)}</Notice>)}
            <div className="form-grid">
              <label className="fld"><span className="label">{d.inputs.check.grams}</span><input className={`input num ${doc?.fields.some((f) => f.key === "pack" && f.confidence === "low") ? "uncertain" : ""}`} inputMode="numeric" value={draft.packG} onChange={(e) => setDraft({ ...draft, packG: e.target.value.replace(/\D/g, "").slice(0, 6) })} aria-invalid={!!err} />{err && <span className="field-err">{err}</span>}</label>
              <label className="fld"><span className="label">{d.inputs.check.packs}</span><input className="input num" inputMode="numeric" value={draft.packs} onChange={(e) => setDraft({ ...draft, packs: e.target.value.replace(/\D/g, "").slice(0, 3) })} /></label>
              <label className="fld"><span className="label">{d.inputs.check.totalPaid}</span><input className={`input num ${doc?.fields.some((f) => f.key === "price" && f.confidence === "low") ? "uncertain" : ""}`} inputMode="decimal" value={draft.price} onChange={(e) => setDraft({ ...draft, price: e.target.value.slice(0, 12) })} /></label>
              <label className="fld"><span className="label">{d.inputs.check.deliveryCost}</span><input className="input num" inputMode="decimal" value={draft.delivery} onChange={(e) => setDraft({ ...draft, delivery: e.target.value.slice(0, 10) })} /></label>
            </div>
            <label className="check"><input type="checkbox" checked={confirmed} onChange={(e) => setConfirmed(e.target.checked)} /><span>{d.inputs.check.confirmAll}</span></label>
            <div className="form-actions sticky-foot">
              <button type="button" className="btn btn-primary" disabled={!confirmed} aria-describedby={!confirmed ? "conf-r" : undefined} onClick={nextFromConfirm}>{d.common.continue}</button>
              <button type="button" className="btn btn-secondary" onClick={() => go(0)}><ArrowLeft aria-hidden />{d.common.back}</button>
            </div>
            {!confirmed && <DisabledReason id="conf-r">{d.inputs.check.confirmAll}</DisabledReason>}
          </section>
        </div>
      )}

      {step >= 2 && res && draft && (
        <div className="grid-main">
          <div className="stack">
            {step === 2 && (
              <section className="surface surface-pad">
                <dl className="kv">
                  <dt>{d.inputs.check.identity}</dt><dd>{product?.registration === "verified-sample" ? <Status tone="ok">{d.inputs.check.matched}</Status> : <Status tone="bad">{d.inputs.check.notMatched}</Status>} {lt(product?.name, locale)}</dd>
                  <dt>{d.inputs.check.formulation}</dt><dd>{product?.formulation}</dd>
                  <dt>{d.inputs.check.restriction}</dt><dd><Status tone={product?.restriction === "ALLOW" ? "ok" : product?.restriction === "DENY" ? "bad" : "warn"}>{d.inputs.check.rules[product?.restriction ?? "UNKNOWN"]}</Status></dd>
                </dl>
                <p className="meta">{lt(product?.restrictionNote, locale)} {d.inputs.check.noDose}</p>
                <Evidence source={SRC.calendar} label={d.inputs.check.viewEvidence} />
              </section>
            )}
            {step === 3 && (
              <section className="surface surface-pad">
                {inv ? (<dl className="kv">
                  <dt>{d.inputs.required}</dt><dd>{kg(inv.requiredG)}</dd><dt>{d.inputs.onHand}</dt><dd>{kg(inv.onHandG)}</dd><dt>{d.inputs.committed}</dt><dd>{kg(inv.committedG)}</dd>
                  <dt>{d.inputs.additional}</dt><dd style={{ fontWeight: 800 }}>{kg(additionalNeedG(inv))}</dd>
                  <dt>{d.inputs.check.buying}</dt><dd>{kg(res.buyingG)} · {res.buyingG <= additionalNeedG(inv) ? <Status tone="ok">{d.inputs.check.covers}</Status> : <Status tone="warn">{d.inputs.check.exceeds}</Status>}</dd>
                </dl>) : <Notice tone="none" title={d.common.notRecorded} />}
                <p className="meta">{d.inputs.needFormula}</p>
              </section>
            )}
            {step === 4 && (
              <section className="surface surface-pad">
                <p className="meta">{d.inputs.check.priceBody}</p>
                <table className="table">
                  <thead><tr><th scope="col">{d.inputs.quotes.seller}</th><th scope="col" className="r">{d.inputs.quotes.pack}</th><th scope="col" className="r">{d.inputs.quotes.total}</th><th scope="col" className="r">{d.inputs.quotes.perKg}</th></tr></thead>
                  <tbody>
                    <tr style={{ background: "var(--leaf-50)" }}><th scope="row">{d.inputs.check.buying}</th><td className="r">{kg(res.buyingG)}</td><td className="r"><Money value={(input!.price + input!.delivery) as Paise} exact /></td><td className="r" style={{ fontWeight: 800 }}>{res.perKg !== null ? formatMoney(res.perKg, locale) : "—"}</td></tr>
                    {QUOTES.filter((q) => q.productId === draft.productId).map((q) => <tr key={q.id}><th scope="row">{lt(q.seller, locale)}{!q.comparable && <> <Status tone="none">{d.inputs.quotes.notComparable}</Status></>}</th><td className="r">{kg(q.packG * q.packs)}</td><td className="r"><Money value={(q.price + q.delivery) as Paise} /></td><td className="r">{q.comparable ? formatMoney(deliveredPerKg(q), locale) : "—"}</td></tr>)}
                  </tbody>
                </table>
                {res.best && <p className="meta">{d.inputs.check.cheapestComparable}: {lt(res.best.seller, locale)} · {formatMoney(res.bestPerKg!, locale)}/kg</p>}
              </section>
            )}
            {step === 5 && (
              <section className="surface surface-pad stack">
                <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>{res.verdicts.map((v) => <Status key={v} tone={tone(v)} icon={v === "PASS_CHECKS" ? undefined : ShieldAlert}>{d.inputs.check.verdicts[v]}</Status>)}</div>
                <p className="meta">{d.inputs.check.passNote}</p>
                {saved && <p role="status" className="notice notice-ok" style={{ margin: 0 }}>{d.inputs.check.saved}</p>}
                <div className="form-actions">
                  {blocking ? <><button type="button" className="btn btn-primary" aria-disabled="true" aria-describedby="pv-r">{d.inputs.check.previewOrder}</button><DisabledReason id="pv-r">{d.inputs.check.previewNotPermitted}</DisabledReason></>
                    : <Link className="btn btn-primary" href="/app/inputs/quotes">{d.inputs.check.compareFixtureQuotes}</Link>}
                  <button type="button" className="btn btn-secondary" onClick={() => setSaved(true)}>{d.inputs.check.saveDraft}</button>
                  <button type="button" className="btn btn-quiet" onClick={() => { setDraft(null); router.replace("/app/inputs/check"); go(0); }}>{d.inputs.check.restart}</button>
                </div>
              </section>
            )}
            <div className="form-actions">
              {step < 5 && <button type="button" className="btn btn-primary" onClick={() => go(step + 1)}>{step === 4 ? d.inputs.check.reviewPurchase : d.common.continue}</button>}
              <button type="button" className="btn btn-secondary" onClick={() => go(step - 1)}><ArrowLeft aria-hidden />{d.common.back}</button>
              {step === 4 && <button type="button" className="btn btn-quiet" onClick={() => go(1)}>{d.inputs.check.editWeight}</button>}
            </div>
          </div>
          <aside className="surface surface-pad" aria-label={d.inputs.check.result}>
            <SectionHead title={d.inputs.check.reasons} />
            <ul className="bullets">{res.verdicts.map((v) => <li key={v}>{d.inputs.check.verdicts[v]}</li>)}</ul>
            {res.perKg !== null && <p style={{ margin: 0 }}><b>{d.inputs.check.price}:</b> {formatMoney(res.perKg, locale)}</p>}
          </aside>
        </div>
      )}
    </div>
  );
}

export default function CheckPage() {
  return (<><PageHeader /><Suspense><CheckFlow /></Suspense></>);
}
