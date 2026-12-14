"use client";
import Link from "next/link";
import { useCatalog, useReportingSeason } from "@/lib/data";
import { useState } from "react";
import { Camera, Plus } from "lucide-react";
import { PageHeader } from "@/components/layout/PageHeader";
import { useI18n, fmt } from "@/lib/i18n";
import { useDemo } from "@/lib/store";
import { lt } from "@/lib/demo/types";
import type { Paise } from "@/lib/format";
import { Money, SectionHead, Status, Notice } from "@/components/ui/primitives";
import { ChartTable, Waterfall } from "@/components/data/charts";
import { Reveal, TactileButton } from "@/components/ui/MotionPrimitives";
import { usePageControl } from "@/lib/assistant/store";

export default function MoneyPage() {
  const { margin, COST_CATEGORIES, SEASONS } = useCatalog();
  const { d, locale } = useI18n();
  const ledger = useDemo((s) => s.ledger);
  const reportSeason = useReportingSeason();
  const farmId = useDemo((s) => s.farmId);
  const seasons = SEASONS.filter((s) => s.farmId === farmId);
  const [seasonId, setSeasonId] = useState(reportSeason);
  const [basis, setBasis] = useState<"actual" | "planned" | "committed">("actual");

  usePageControl("money", (patch) => {
    if (typeof patch.seasonId === "string" && seasons.some((s) => s.id === patch.seasonId)) setSeasonId(patch.seasonId);
    if (patch.basis === "actual" || patch.basis === "planned" || patch.basis === "committed") setBasis(patch.basis);
  });
  const m = margin(ledger, seasonId, basis);
  const a = margin(ledger, seasonId, "actual");
  const fin = ledger.filter((x) => x.seasonId === seasonId && (x.kind === "loan-receipt" || x.kind === "loan-repayment" || x.kind === "subsidy"));
  const steps = [
    { label: d.money.revenue, value: m.revenue, kind: "start" as const },
    ...COST_CATEGORIES.filter((c) => m.costs[c] !== 0).map((c) => ({ label: d.money.categories[c], value: m.costs[c], kind: "sub" as const })),
    { label: d.money.netMargin, value: m.net, kind: "total" as const },
  ];
  const basisLabel = d.money[basis];

  return (
    <>
      <PageHeader actions={<>
        <TactileButton href="/app/money/entries/new" variant="primary" tactical>
          <span style={{ display: "inline-flex", alignItems: "center", gap: 8 }}><Plus aria-hidden />{d.money.addExpense}</span>
        </TactileButton>
        <TactileButton href="/app/money/entries/new?kind=sale" variant="secondary">{d.money.addSale}</TactileButton>
      </>}>
        <div className="ctx-bar">
          <label className="fld" style={{ flexDirection: "row", alignItems: "center", gap: 8 }}><span className="label">{d.money.seasonSel}</span>
            <select className="select" style={{ width: "auto", minHeight: 40 }} value={seasonId} onChange={(e) => setSeasonId(e.target.value)}>
              {seasons.map((s) => <option key={s.id} value={s.id}>{lt(s.name, locale)}</option>)}
            </select></label>
          <TactileButton variant="quiet" size="sm" href="/app/inputs/documents">
            <span style={{ display: "inline-flex", alignItems: "center", gap: 6 }}><Camera aria-hidden />{d.money.scanReceipt}</span>
          </TactileButton>
          <TactileButton variant="quiet" size="sm" href="/app/money/ledger">{d.money.viewLedger}</TactileButton>
          <TactileButton variant="quiet" size="sm" href="/app/money/cashflow">{d.money.cashflow}</TactileButton>
          <TactileButton variant="quiet" size="sm" href="/app/money/attribution">{d.money.attribution}</TactileButton>
        </div>
      </PageHeader>
      <div className="wrap stack">
        <Reveal>
          <div className="grid-3">
            <section className="surface surface-pad focal-soft">
              <p className="label">{d.money.actualNet}</p>
              <p className="kpi num" style={{ fontSize: 38 }}><Money value={a.net} /></p>
              <p className="meta">{fmt(d.money.coverageBody, { n: a.recordedCategories, total: COST_CATEGORIES.length, v: a.verifiedShare.verified, e: a.verifiedShare.total })}</p>
            </section>
            <section className="surface surface-pad"><p className="label">{d.money.actual} · {d.money.revenue}</p><p className="kpi num"><Money value={a.revenue} /></p><p className="meta">{d.money.cashBasis}</p></section>
            <section className="surface surface-pad"><p className="label">{d.money.actual} · {d.money.totalCosts}</p><p className="kpi num"><Money value={a.totalCost} /></p></section>
          </div>
        </Reveal>

        <Reveal delay={0.05}>
          <section className="surface surface-pad" aria-labelledby="wf-h">
            <SectionHead id="wf-h" title={`${d.money.netMargin} — ${basisLabel}`} sub={d.money.basisNote}
              action={<div role="group" aria-label={d.money.basisNote} style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
                {(["actual", "planned", "committed"] as const).map((b) => <button key={b} type="button" className="chip" aria-pressed={basis === b} onClick={() => setBasis(b)}>{d.money[b]}</button>)}
              </div>} />
            {m.revenue === 0 && m.totalCost === 0 ? <Notice tone="none" title={d.common.notRecorded} /> : (
              <ChartTable title={`${d.money.netMargin} · ${basisLabel}`}
                summary={steps.map((s) => `${s.label} ${s.value / 100}`).join(", ")}
                chart={<Waterfall steps={steps} />}
                table={<table className="table"><thead><tr><th scope="col">{d.money.ledger.category}</th><th scope="col" className="r">{d.money.ledger.amount}</th></tr></thead>
                  <tbody>{steps.map((s) => <tr key={s.label}><th scope="row">{s.label}</th><td className="r num"><Money value={(s.kind === "sub" ? -s.value : s.value) as Paise} /></td></tr>)}</tbody></table>} />
            )}
          </section>
        </Reveal>

        <Reveal delay={0.08}>
          <section className="surface surface-pad" aria-labelledby="fin-h">
            <SectionHead id="fin-h" title={d.money.financing} />
            <ul className="row-list">
              {fin.map((x) => (
                <li key={x.id} className="row-item">
                  <span style={{ flex: 1 }}><b>{lt(x.description, locale)}</b><span className="meta" style={{ display: "block" }}>{d.money.kinds[x.kind]} · {d.money[x.basis]}</span></span>
                  <Money value={x.amount} />
                  {x.kind === "subsidy" && <Status tone="warn">{d.money.subsidyPending}</Status>}
                </li>
              ))}
            </ul>
          </section>
        </Reveal>

        <div className="grid-3">
          {[["/app/money/cashflow", d.money.cashflow, d.routes.cashflow.intro], ["/app/money/attribution", d.money.attribution, d.routes.attribution.intro], ["/app/money/outcomes", d.money.outcomes, d.routes.outcomes.intro]].map(([h, t, i]) => (
            <Link key={h} href={h!} className="surface surface-pad link-card"><span className="dir-name">{t}</span><span className="meta">{i}</span></Link>
          ))}
        </div>
      </div>
    </>
  );
}
