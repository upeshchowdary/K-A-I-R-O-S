"use client";
import Link from "next/link";
import { useCatalog, useReportingSeason } from "@/lib/data";
import { useState } from "react";
import { Download } from "lucide-react";
import { PageHeader } from "@/components/layout/PageHeader";
import { useI18n } from "@/lib/i18n";
import { useDemo } from "@/lib/store";
import { lt } from "@/lib/demo/types";
import { csvCell, type Paise } from "@/lib/format";
import { Money, Notice, SectionHead, Status } from "@/components/ui/primitives";
import { ChartTable, Waterfall } from "@/components/data/charts";

export default function AttributionPage() {
  const { ATTRIBUTION, margin, COST_CATEGORIES } = useCatalog();
  const { d, locale } = useI18n();
  const ledger = useDemo((s) => s.ledger);
  const reportSeason = useReportingSeason();
  const [baseline, setBaseline] = useState<"quote" | "prior">("quote");
  const [msg, setMsg] = useState("");
  const m = margin(ledger, reportSeason, "actual");
  const verified = ATTRIBUTION.filter((a) => a.kind === "verified");
  const total = verified.reduce((s, a) => s + (a.baseline - a.actual), 0) as Paise;
  const est = ATTRIBUTION.find((a) => a.kind === "estimated")!;
  const steps = [{ label: d.money.revenue, value: m.revenue, kind: "start" as const }, ...COST_CATEGORIES.filter((c) => m.costs[c]).map((c) => ({ label: d.money.categories[c], value: m.costs[c], kind: "sub" as const })), { label: d.money.netMargin, value: m.net, kind: "total" as const }];
  const exportSummary = () => {
    const lines = ["# Illustrative demo data — KAIROS frontend prototype", "item,kind,baseline_inr,actual_inr,saving_inr",
      ...verified.map((a) => [lt(a.label, "en"), a.kind, (a.baseline / 100).toFixed(2), (a.actual / 100).toFixed(2), ((a.baseline - a.actual) / 100).toFixed(2)].map((v) => csvCell(v)).join(","))];
    const url = URL.createObjectURL(new Blob([lines.join("\r\n")], { type: "text/csv;charset=utf-8" }));
    const a = document.createElement("a"); a.href = url; a.download = "kairos-demo-attribution-illustrative.csv"; a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000); setMsg(d.money.attr.exported);
  };

  return (
    <>
      <PageHeader actions={<>
        <Link className="btn btn-primary" href="/app/money/outcomes">{d.money.attr.review}</Link>
        <button type="button" className="btn btn-secondary" onClick={exportSummary}><Download aria-hidden />{d.money.attr.export}</button>
      </>} />
      <div className="wrap stack">
        {msg && <p role="status" className="meta">{msg}</p>}
        <Notice tone="info" title={d.money.attr.noAi} />
        <section className="surface surface-pad">
          <SectionHead title={`${d.money.netMargin} · ${d.money.actual}`} />
          <ChartTable title={d.money.netMargin} summary={steps.map((s) => `${s.label} ${s.value / 100}`).join(", ")} chart={<Waterfall steps={steps} height={260} />}
            table={<table className="table"><tbody>{steps.map((s) => <tr key={s.label}><th scope="row">{s.label}</th><td className="r"><Money value={(s.kind === "sub" ? -s.value : s.value) as Paise} /></td></tr>)}</tbody></table>} />
        </section>
        <div className="grid-2">
          <section className="surface surface-pad">
            <SectionHead title={d.money.attr.verified} action={<label className="fld" style={{ flexDirection: "row", gap: 8, alignItems: "center" }}><span className="label">{d.money.attr.chosenBaseline}</span>
              <select className="select" style={{ width: "auto", minHeight: 40 }} value={baseline} onChange={(e) => setBaseline(e.target.value as "quote" | "prior")}><option value="quote">{d.money.attr.baselineQuote}</option><option value="prior">{d.money.attr.baselinePrior}</option></select></label>} />
            {baseline === "prior" ? <Notice tone="warn" title={d.money.attr.priorNote} /> : (<>
              <table className="table">
                <thead><tr><th scope="col">{d.money.ledger.description}</th><th scope="col" className="r">{d.money.attr.baseline}</th><th scope="col" className="r">{d.money.actual}</th><th scope="col" className="r">{d.money.attr.saving}</th></tr></thead>
                <tbody>{verified.map((a) => { const s = (a.baseline - a.actual) as Paise; return (
                  <tr key={a.id}><th scope="row">{lt(a.label, locale)}<span className="meta" style={{ display: "block", fontWeight: 400 }}>{lt(a.note, locale)}</span></th><td className="r"><Money value={a.baseline} /></td><td className="r"><Money value={a.actual} /></td>
                    <td className="r" style={{ color: s < 0 ? "var(--danger-ink)" : "var(--success-ink)", fontWeight: 750 }}><Money value={s} signed /></td></tr>); })}</tbody>
                <tfoot><tr><th scope="row">{d.money.attr.verifiedTotal}</th><td /><td /><td className="r" style={{ fontWeight: 800 }}><Money value={total} signed /></td></tr></tfoot>
              </table>
              <p className="meta">{d.money.attr.negative} · {d.money.attr.frozen}</p>
            </>)}
          </section>
          <section className="surface surface-pad">
            <SectionHead title={d.money.attr.estimated} />
            <p className="kpi"><Money value={est.range![0]} /> – <Money value={est.range![1]} /></p>
            <p style={{ margin: "0 0 6px", fontWeight: 650 }}>{lt(est.label, locale)}</p>
            <p className="meta">{lt(est.note, locale)}</p>
            <Status tone="warn">{d.status.estimate}</Status>
          </section>
        </div>
      </div>
    </>
  );
}
