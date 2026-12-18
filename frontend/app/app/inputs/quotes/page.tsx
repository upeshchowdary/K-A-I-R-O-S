"use client";
import { useState } from "react";
import { Plus } from "lucide-react";
import { PageHeader } from "@/components/layout/PageHeader";
import { useI18n, fmt } from "@/lib/i18n";
import { useCatalog } from "@/lib/data";
import { useDemo } from "@/lib/store";
import { lt } from "@/lib/demo/types";
import { formatMoney, formatShort, formatNumber, DEMO_NOW, type Paise } from "@/lib/format";
import { Dialog } from "@/components/ui/Dialog";
import { Money, Notice, Status, SectionHead, DisabledReason } from "@/components/ui/primitives";
import { Reveal, TactileButton } from "@/components/ui/MotionPrimitives";
import { usePageControl } from "@/lib/assistant/store";

export default function QuotesPage() {
  const { QUOTES, PRODUCTS, deliveredPerKg } = useCatalog();
  const { d, locale } = useI18n();
  const quoteRequests = useDemo((s) => s.quoteRequests);
  const addQuoteRequest = useDemo((s) => s.addQuoteRequest);
  const productId = QUOTES[0]!.productId;
  const product = PRODUCTS.find((p) => p.id === productId);
  const [onlyComparable, setOnlyComparable] = useState(true);
  const [needKg, setNeedKg] = useState("1");
  const [sel, setSel] = useState<string | null>(null);
  const [terms, setTerms] = useState<string | null>(null);
  const [rfqOpen, setRfqOpen] = useState(false);
  const [rfqProduct, setRfqProduct] = useState(productId);
  const [rfqQty, setRfqQty] = useState("2");
  const [rfqMaxPrice, setRfqMaxPrice] = useState("600");
  const [rfqWindow, setRfqWindow] = useState("Within 5 days");
  const [rfqNote, setRfqNote] = useState("");
  const [msg, setMsg] = useState("");

  usePageControl("inputs_quotes", (patch) => {
    if (typeof patch.onlyComparable === "boolean") setOnlyComparable(patch.onlyComparable);
    if (typeof patch.needKg === "string" || typeof patch.needKg === "number") setNeedKg(String(patch.needKg));
    if (typeof patch.selectedQuoteId === "string" && QUOTES.some((q) => q.id === patch.selectedQuoteId)) setSel(patch.selectedQuoteId);
  });
  const isValid = (q: (typeof QUOTES)[number]) => new Date(q.validTo) > DEMO_NOW;
  const rows = QUOTES.filter((q) => q.productId === productId && (!onlyComparable || q.comparable))
    .sort((a, b) => Number(b.comparable) - Number(a.comparable) || deliveredPerKg(a) - deliveredPerKg(b));
  const need = Math.max(0, Number(needKg) || 0);
  const selected = QUOTES.find((q) => q.id === sel);
  const canPreview = !!selected && selected.comparable && isValid(selected);
  const tq = QUOTES.find((q) => q.id === terms);

  const previewHref = selected
    ? `/app/actions/act-input-order?quoteId=${encodeURIComponent(selected.id)}&needKg=${encodeURIComponent(needKg || "1")}`
    : "/app/actions/act-input-order";

  const submitRfq = (e: React.FormEvent) => {
    e.preventDefault();
    addQuoteRequest({
      id: `rfq-${Date.now().toString(36)}`,
      productId: rfqProduct,
      qtyKg: Math.max(1, Number(rfqQty) || 1),
      maxUnitPrice: rfqMaxPrice.trim() || "—",
      deliveryWindow: rfqWindow.trim() || "Flexible",
      note: rfqNote.trim() || undefined,
      createdAt: DEMO_NOW.toISOString(),
    });
    setRfqOpen(false);
    setRfqNote("");
    setMsg(d.inputs.quotes.requested);
  };

  return (
    <>
      <PageHeader title={d.routes.quotes.title} intro={`${lt(product?.name, locale)} · ${d.inputs.quotes.note}`}
        actions={canPreview ? <TactileButton variant="primary" tactical href={previewHref}>{d.inputs.quotes.previewSelected}</TactileButton>
          : <button type="button" className="btn btn-primary" aria-disabled="true" aria-describedby="qp-r">{d.inputs.quotes.previewSelected}</button>} />
      <div className="wrap stack">
        {!canPreview && <DisabledReason id="qp-r">{d.inputs.quotes.previewBlocked}</DisabledReason>}
        <div className="toolbar">
          <label className="check" style={{ margin: 0 }}><input type="checkbox" checked={onlyComparable} onChange={(e) => setOnlyComparable(e.target.checked)} /><span>{d.inputs.quotes.comparableOnly}</span></label>
          <label className="fld" style={{ flexDirection: "row", alignItems: "center", gap: 8 }}><span className="label">{d.inputs.quotes.quantity}</span><input className="input num" style={{ width: 110 }} inputMode="decimal" value={needKg} onChange={(e) => setNeedKg(e.target.value.replace(/[^0-9.]/g, "").slice(0, 6))} /></label>
          <TactileButton variant="secondary" size="sm" onClick={() => { setRfqQty(needKg || "1"); setRfqOpen(true); }}>
            <span style={{ display: "inline-flex", alignItems: "center", gap: 6 }}><Plus aria-hidden width={15} />{d.inputs.quotes.requestQuote}</span>
          </TactileButton>
        </div>
        {msg && <Notice tone="info" title={msg} />}
        <Reveal>
          <section className="surface" style={{ overflowX: "auto" }}>
            <table className="table">
              <thead><tr><th scope="col">{d.inputs.quotes.seller}</th><th scope="col" className="r">{d.inputs.quotes.pack}</th><th scope="col" className="r">{d.inputs.quotes.total}</th><th scope="col" className="r">{d.inputs.quotes.perKg}</th><th scope="col">{d.inputs.quotes.expires}</th><th scope="col">{d.inputs.quotes.terms}</th><th scope="col"><span className="sr-only">{d.inputs.quotes.selectOffer}</span></th></tr></thead>
              <tbody>{rows.map((q) => {
                const valid = isValid(q);
                const packKg = (q.packG * q.packs) / 1000;
                const packsNeeded = need > 0 ? Math.ceil(need / packKg) : 0;
                return (
                  <tr key={q.id} data-chosen={sel === q.id || undefined}>
                    <th scope="row">{lt(q.seller, locale)}<span className="meta" style={{ display: "block", fontWeight: 400 }}>{q.quality}</span>{!q.comparable && <span className="meta" style={{ display: "block", color: "var(--danger-ink)" }}>{lt(q.reasonNotComparable, locale)}</span>}</th>
                    <td className="r num">{formatNumber(packKg, locale, 3)} kg{need > 0 && <span className="meta" style={{ display: "block" }}>{fmt(d.inputs.quotes.packsNeeded, { n: packsNeeded, kg: formatNumber(packsNeeded * packKg, locale, 2) })}</span>}</td>
                    <td className="r num"><Money value={(q.price + q.delivery) as Paise} /><span className="meta" style={{ display: "block" }}>{formatMoney(q.price, locale)} + {formatMoney(q.delivery, locale)}</span></td>
                    <td className="r num" style={{ fontWeight: 800 }}>{q.comparable ? formatMoney(deliveredPerKg(q), locale) : <Status tone="none">{d.inputs.quotes.notComparable}</Status>}</td>
                    <td className="num">{valid ? formatShort(q.validTo, locale) : <Status tone="none">{d.inputs.quotes.expired}</Status>}</td>
                    <td><TactileButton variant="quiet" size="sm" onClick={() => setTerms(q.id)}>{d.inputs.quotes.terms}</TactileButton></td>
                    <td><TactileButton variant={sel === q.id ? "primary" : "secondary"} size="sm" disabled={!valid || !q.comparable} onClick={() => setSel(q.id)}>{sel === q.id ? d.inputs.quotes.selected : d.inputs.quotes.selectOffer}</TactileButton></td>
                  </tr>);
              })}</tbody>
            </table>
          </section>
        </Reveal>
        {quoteRequests.length > 0 && (
          <Reveal delay={0.05}>
            <section className="surface surface-pad stack">
              <SectionHead title="Simulated quote requests (RFQs)" sub="Persisted locally on this device — no external seller is contacted." />
              <ul className="row-list">
                {quoteRequests.map((r) => {
                  const p = PRODUCTS.find((x) => x.id === r.productId);
                  return (
                    <li key={r.id} className="row-item" style={{ justifyContent: "space-between", flexWrap: "wrap" }}>
                      <div style={{ flex: 1, minWidth: 200 }}>
                        <b>{lt(p?.name, locale) || r.productId}</b>
                        <span className="meta" style={{ display: "block" }}>
                          <span className="num">{r.qtyKg} kg</span> · Max ₹<span className="num">{r.maxUnitPrice}</span>/kg · {r.deliveryWindow}
                          {r.note ? ` · ${r.note}` : ""}
                        </span>
                      </div>
                      <Status tone="info">Logged ({formatShort(r.createdAt, locale)})</Status>
                    </li>
                  );
                })}
              </ul>
            </section>
          </Reveal>
        )}
        <p className="meta">{d.common.noRealTransactions}</p>
      </div>
      <Dialog open={rfqOpen} onOpenChange={setRfqOpen} variant="sheet" title={d.inputs.quotes.requestQuote} description={d.inputs.quotes.note}>
        <form onSubmit={submitRfq} className="stack">
          <label className="fld">
            <span className="label">{d.inputs.product}</span>
            <select className="select" value={rfqProduct} onChange={(e) => setRfqProduct(e.target.value)}>
              {PRODUCTS.map((p) => <option key={p.id} value={p.id}>{lt(p.name, locale)}</option>)}
            </select>
          </label>
          <div className="form-grid">
            <label className="fld">
              <span className="label">{d.inputs.quotes.quantity}</span>
              <input className="input num" inputMode="decimal" value={rfqQty} onChange={(e) => setRfqQty(e.target.value.replace(/[^0-9.]/g, "").slice(0, 6))} required />
            </label>
            <label className="fld">
              <span className="label">Max delivered price (₹/kg)</span>
              <input className="input num" inputMode="decimal" value={rfqMaxPrice} onChange={(e) => setRfqMaxPrice(e.target.value.replace(/[^0-9.]/g, "").slice(0, 8))} />
            </label>
          </div>
          <label className="fld">
            <span className="label">Preferred delivery window</span>
            <input className="input" value={rfqWindow} maxLength={60} onChange={(e) => setRfqWindow(e.target.value)} />
          </label>
          <label className="fld">
            <span className="label">Note <span className="meta">({d.common.optional})</span></span>
            <input className="input" value={rfqNote} maxLength={120} placeholder="Sealed pack & batch number required" onChange={(e) => setRfqNote(e.target.value)} />
          </label>
          <div className="form-actions">
            <TactileButton type="submit" variant="primary" tactical disabled={!(Number(rfqQty) > 0)}>{d.inputs.quotes.requestQuote}</TactileButton>
            <TactileButton variant="secondary" onClick={() => setRfqOpen(false)}>{d.common.cancel}</TactileButton>
          </div>
        </form>
      </Dialog>
      <Dialog open={!!tq} onOpenChange={(o) => !o && setTerms(null)} variant="sheet" title={d.inputs.quotes.termsTitle} description={tq ? lt(tq.seller, locale) : ""}>
        {tq && <dl className="kv"><dt>{d.inputs.quotes.terms}</dt><dd>{lt(tq.terms, locale)}</dd><dt>{d.inputs.quotes.pack}</dt><dd className="num">{tq.packG} g × {tq.packs}</dd><dt>{d.inputs.quotes.expires}</dt><dd className="num">{formatShort(tq.validTo, locale)}</dd><dt>{d.common.source}</dt><dd>{d.common.demoBadge}</dd></dl>}
      </Dialog>
    </>
  );
}
