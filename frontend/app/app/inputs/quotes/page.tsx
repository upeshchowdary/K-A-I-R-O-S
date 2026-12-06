"use client";
import Link from "next/link";
import { useState } from "react";
import { PageHeader } from "@/components/layout/PageHeader";
import { useI18n, fmt } from "@/lib/i18n";
import { useCatalog } from "@/lib/data";
import { lt } from "@/lib/demo/types";
import { formatMoney, formatShort, formatNumber, DEMO_NOW, type Paise } from "@/lib/format";
import { Dialog } from "@/components/ui/Dialog";
import { Money, Notice, Status, DisabledReason } from "@/components/ui/primitives";

export default function QuotesPage() {
  const { QUOTES, PRODUCTS, deliveredPerKg } = useCatalog();
  const { d, locale } = useI18n();
  const productId = QUOTES[0]!.productId;
  const product = PRODUCTS.find((p) => p.id === productId);
  const [onlyComparable, setOnlyComparable] = useState(true);
  const [needKg, setNeedKg] = useState("1");
  const [sel, setSel] = useState<string | null>(null);
  const [terms, setTerms] = useState<string | null>(null);
  const [req, setReq] = useState(false);
  const isValid = (q: (typeof QUOTES)[number]) => new Date(q.validTo) > DEMO_NOW;
  const rows = QUOTES.filter((q) => q.productId === productId && (!onlyComparable || q.comparable))
    .sort((a, b) => Number(b.comparable) - Number(a.comparable) || deliveredPerKg(a) - deliveredPerKg(b));
  const need = Math.max(0, Number(needKg) || 0);
  const selected = QUOTES.find((q) => q.id === sel);
  const canPreview = !!selected && selected.comparable && isValid(selected);
  const tq = QUOTES.find((q) => q.id === terms);

  return (
    <>
      <PageHeader title={d.routes.quotes.title} intro={`${lt(product?.name, locale)} · ${d.inputs.quotes.note}`}
        actions={canPreview ? <Link className="btn btn-primary" href="/app/actions/act-input-order">{d.inputs.quotes.previewSelected}</Link>
          : <button type="button" className="btn btn-primary" aria-disabled="true" aria-describedby="qp-r">{d.inputs.quotes.previewSelected}</button>} />
      <div className="wrap stack">
        {!canPreview && <DisabledReason id="qp-r">{d.inputs.quotes.previewBlocked}</DisabledReason>}
        <div className="toolbar">
          <label className="check" style={{ margin: 0 }}><input type="checkbox" checked={onlyComparable} onChange={(e) => setOnlyComparable(e.target.checked)} /><span>{d.inputs.quotes.comparableOnly}</span></label>
          <label className="fld" style={{ flexDirection: "row", alignItems: "center", gap: 8 }}><span className="label">{d.inputs.quotes.quantity}</span><input className="input num" style={{ width: 110 }} inputMode="decimal" value={needKg} onChange={(e) => setNeedKg(e.target.value.replace(/[^0-9.]/g, "").slice(0, 6))} /></label>
          <button type="button" className="btn btn-quiet btn-sm" onClick={() => setReq(true)}>{d.inputs.quotes.requestQuote}</button>
        </div>
        {req && <Notice tone="info" title={d.inputs.quotes.requested} />}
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
                  <td className="r">{formatNumber(packKg, locale, 3)} kg{need > 0 && <span className="meta" style={{ display: "block" }}>{fmt(d.inputs.quotes.packsNeeded, { n: packsNeeded, kg: formatNumber(packsNeeded * packKg, locale, 2) })}</span>}</td>
                  <td className="r"><Money value={(q.price + q.delivery) as Paise} /><span className="meta" style={{ display: "block" }}>{formatMoney(q.price, locale)} + {formatMoney(q.delivery, locale)}</span></td>
                  <td className="r" style={{ fontWeight: 800 }}>{q.comparable ? formatMoney(deliveredPerKg(q), locale) : <Status tone="none">{d.inputs.quotes.notComparable}</Status>}</td>
                  <td>{valid ? formatShort(q.validTo, locale) : <Status tone="none">{d.inputs.quotes.expired}</Status>}</td>
                  <td><button type="button" className="btn btn-quiet btn-sm" onClick={() => setTerms(q.id)}>{d.inputs.quotes.terms}</button></td>
                  <td><button type="button" className="btn btn-secondary btn-sm" disabled={!valid || !q.comparable} aria-pressed={sel === q.id} onClick={() => setSel(q.id)}>{sel === q.id ? d.inputs.quotes.selected : d.inputs.quotes.selectOffer}</button></td>
                </tr>);
            })}</tbody>
          </table>
        </section>
        <p className="meta">{d.common.noRealTransactions}</p>
      </div>
      <Dialog open={!!tq} onOpenChange={(o) => !o && setTerms(null)} variant="sheet" title={d.inputs.quotes.termsTitle} description={tq ? lt(tq.seller, locale) : ""}>
        {tq && <dl className="kv"><dt>{d.inputs.quotes.terms}</dt><dd>{lt(tq.terms, locale)}</dd><dt>{d.inputs.quotes.pack}</dt><dd>{tq.packG} g × {tq.packs}</dd><dt>{d.inputs.quotes.expires}</dt><dd>{formatShort(tq.validTo, locale)}</dd><dt>{d.common.source}</dt><dd>{d.common.demoBadge}</dd></dl>}
      </Dialog>
    </>
  );
}
