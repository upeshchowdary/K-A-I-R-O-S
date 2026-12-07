"use client";
import Link from "next/link";
import { notFound, useParams } from "next/navigation";
import { useState } from "react";
import { Download, SlidersHorizontal } from "lucide-react";
import { PageHeader } from "@/components/layout/PageHeader";
import { useI18n } from "@/lib/i18n";
import { useCatalog } from "@/lib/data";
import { lt } from "@/lib/demo/types";
import { csvCell, formatDate, formatNumber, DEMO_NOW, type Paise } from "@/lib/format";
import { ChartTable, IntervalChart } from "@/components/data/charts";
import { Money, Notice, Status, SectionHead, Evidence, DisabledReason } from "@/components/ui/primitives";
import { Dialog } from "@/components/ui/Dialog";

export default function ScenarioDetail() {
  const { SCENARIOS } = useCatalog();
  const { id } = useParams<{ id: string }>();
  if (!SCENARIOS.some((s) => s.id === id)) notFound();
  return <View id={id} />;
}

function View({ id }: { id: string }) {
  const { SCENARIOS, FIELDS, SRC } = useCatalog();
  const { d, locale } = useI18n();
  const s = SCENARIOS.find((x) => x.id === id)!;
  const [chosen, setChosen] = useState<string | null>(null);
  const [assume, setAssume] = useState(false);
  const [msg, setMsg] = useState("");
  const base = s.options.find((o) => o.kind === "baseline")!;
  const expired = new Date(s.expires) < DEMO_NOW;
  const sel = s.options.find((o) => o.id === chosen);
  const canAct = !!sel && sel.feasible && sel.kind === "alternative" && !expired;
  const noFeasible = !s.options.some((o) => o.kind === "alternative" && o.feasible);
  const exportCsv = () => {
    const lines = ["# Illustrative demo data — KAIROS plan comparison", "option,p10_inr,p50_inr,p90_inr,cash_inr,water_mm,labour_days,feasible",
      ...s.options.map((o) => [lt(o.label, "en"), o.margin.p10 / 100, o.margin.p50 / 100, o.margin.p90 / 100, o.cashNeed / 100, o.waterMm, o.labourDays, o.feasible ? "yes" : "no"].map((v) => csvCell(v)).join(","))];
    const url = URL.createObjectURL(new Blob([lines.join("\r\n")], { type: "text/csv;charset=utf-8" }));
    const a = document.createElement("a"); a.href = url; a.download = "kairos-demo-plan-comparison-illustrative.csv"; a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000); setMsg(d.scen.exported);
  };
  const res = (v: number, lim: number, fmtV: string) => <span style={{ color: v > lim ? "var(--danger-ink)" : undefined, fontWeight: v > lim ? 800 : undefined }}>{fmtV}</span>;

  return (
    <>
      <PageHeader title={lt(s.title, locale)} intro={`${s.fieldIds.map((f) => lt(FIELDS.find((x) => x.id === f)?.name, locale)).join(", ")} · ${d.scen.created} ${formatDate(s.created, locale)} · ${d.scen.expires} ${formatDate(s.expires, locale)}`}
        actions={canAct ? <Link className="btn btn-primary" href="/app/actions">{d.scen.createAction}</Link>
          : <button type="button" className="btn btn-primary" aria-disabled="true" aria-describedby="act-r">{d.scen.createAction}</button>} />
      <div className="wrap stack">
        {!canAct && <DisabledReason id="act-r">{expired ? d.scen.expired : d.scen.actionBlocked}</DisabledReason>}
        {msg && <p role="status" className="meta">{msg}</p>}
        {noFeasible && <Notice tone="warn" title={d.scen.noFeasible} />}
        <section className="surface surface-pad">
          <SectionHead title={d.scen.margin} sub={d.scen.rangeNote}
            action={<div className="form-actions"><button type="button" className="btn btn-quiet btn-sm" onClick={() => setAssume(true)}><SlidersHorizontal aria-hidden />{d.scen.changeAssumptions}</button><button type="button" className="btn btn-quiet btn-sm" onClick={exportCsv}><Download aria-hidden />{d.scen.export}</button></div>} />
          <ChartTable title={d.scen.margin} summary={s.options.map((o) => `${lt(o.label, locale)}: ${o.margin.p10 / 100}–${o.margin.p90 / 100}, middle ${o.margin.p50 / 100}${o.feasible ? "" : ", blocked"}`).join("; ")}
            chart={<IntervalChart unit="₹" rows={s.options.map((o) => ({ label: lt(o.label, locale).slice(0, 30), p10: o.margin.p10, p50: o.margin.p50, p90: o.margin.p90, blocked: !o.feasible, tag: o.kind === "baseline" ? d.scen.baseline : o.feasible ? d.scen.feasible : o.blockedBy === "cash" ? d.scen.byCash : d.scen.byWater }))} />}
            table={<table className="table"><thead><tr><th scope="col" /><th scope="col" className="r">{d.scen.low}</th><th scope="col" className="r">{d.scen.middle}</th><th scope="col" className="r">{d.scen.high}</th></tr></thead>
              <tbody>{s.options.map((o) => <tr key={o.id}><th scope="row">{lt(o.label, locale)}</th><td className="r"><Money value={o.margin.p10} /></td><td className="r"><Money value={o.margin.p50} /></td><td className="r"><Money value={o.margin.p90} /></td></tr>)}</tbody></table>} />
          <div className="legend"><span><i className="sw" style={{ background: "var(--brand-800)", opacity: .35 }} />{d.scen.low} – {d.scen.high}</span><span><i className="sw" style={{ background: "#fff", border: "3px solid var(--brand-800)", borderRadius: 10, width: 12 }} />{d.scen.middle}</span><span><i className="sw" style={{ background: "var(--nodata-ink)", opacity: .35 }} />{d.scen.blocked}</span></div>
        </section>

        <div className="scen-grid">
          {s.options.map((o) => (
            <article key={o.id} className="surface surface-pad scen-opt" data-blocked={!o.feasible || undefined} data-chosen={chosen === o.id || undefined}>
              <div style={{ display: "flex", gap: 6, flexWrap: "wrap", marginBottom: 8 }}>
                <Status tone={o.kind === "baseline" ? "info" : o.feasible ? "ok" : "bad"}>{o.kind === "baseline" ? d.scen.baseline : o.feasible ? d.scen.feasible : o.blockedBy === "cash" ? d.scen.byCash : d.scen.byWater}</Status>
                {o.support === "assumed-yield" && <Status tone="warn">{d.scen.assumedYield}</Status>}
              </div>
              <h3 className="sh-t" style={{ fontSize: 17 }}>{lt(o.label, locale)}</h3>
              <p className="kpi" style={{ fontSize: 26 }}><Money value={o.margin.p50} /></p>
              {o.kind === "alternative" && <p className="meta" style={{ margin: "0 0 8px" }}><Money value={(o.margin.p50 - base.margin.p50) as Paise} signed /> {d.scen.vsBaseline}</p>}
              <dl className="mini-dl">
                <dt>{d.scen.cash}</dt><dd>{res(o.cashNeed, s.limits.cash, "")}<Money value={o.cashNeed} /></dd>
                <dt>{d.scen.water}</dt><dd>{res(o.waterMm, s.limits.waterMm, `${formatNumber(o.waterMm, locale)} ${d.units.mm}`)}</dd>
                <dt>{d.scen.labour}</dt><dd>{res(o.labourDays, s.limits.labourDays, `${o.labourDays} ${d.units.days}`)}</dd>
              </dl>
              {o.blockedNote && <p className="meta" style={{ color: "var(--danger-ink)" }}>{lt(o.blockedNote, locale)}</p>}
              <p className="meta">{lt(o.note, locale)}</p>
              {o.kind === "alternative" && <button type="button" className="btn btn-secondary btn-sm" disabled={!o.feasible} aria-pressed={chosen === o.id} onClick={() => setChosen(o.id)}>{chosen === o.id ? d.inputs.quotes.selected : d.inputs.quotes.selectOffer}</button>}
            </article>
          ))}
        </div>

        <div className="grid-2">
          <section className="surface surface-pad"><SectionHead title={d.scen.limits} /><dl className="kv"><dt>{d.scen.limitCash}</dt><dd><Money value={s.limits.cash} /></dd><dt>{d.scen.limitWater}</dt><dd>{formatNumber(s.limits.waterMm, locale)} {d.units.mm}</dd><dt>{d.scen.limitLabour}</dt><dd>{s.limits.labourDays} {d.units.days}</dd></dl></section>
          <section className="surface surface-pad"><SectionHead title={d.scen.assumptions} /><ul className="bullets">{s.assumptions.map((a, i) => <li key={i}>{lt(a, locale)}</li>)}</ul>
            <h3 className="label">{d.scen.missing}</h3><ul className="bullets">{s.missing.map((a, i) => <li key={i}>{lt(a, locale)}</li>)}</ul><Evidence source={SRC.calendar} label={d.scen.viewEvidence} /></section>
        </div>
      </div>
      <Dialog open={assume} onOpenChange={setAssume} variant="sheet" title={d.scen.changeAssumptions} description={d.scen.runNote}
        footer={<><button type="button" className="btn btn-secondary" onClick={() => setAssume(false)}>{d.common.cancel}</button><Link className="btn btn-primary" href="/app/farm/scenarios/new">{d.scen.newComparison}</Link></>}>
        <ul className="bullets">{s.assumptions.map((a, i) => <li key={i}>{lt(a, locale)}</li>)}</ul>
      </Dialog>
    </>
  );
}
