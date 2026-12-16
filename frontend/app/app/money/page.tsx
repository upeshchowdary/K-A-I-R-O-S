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
import { RiverChart } from "@/components/data/RiverChart";
import { RollMoney } from "@/components/ws/Roll";
import { Reveal, TactileButton } from "@/components/ui/MotionPrimitives";
import { usePageControl } from "@/lib/assistant/store";

export default function MoneyPage() {
  const { margin, COST_CATEGORIES, SEASONS } = useCatalog();
  const { d, locale } = useI18n();
  const ledger = useDemo((s) => s.ledger);
  const reportSeason = useReportingSeason();
  const farmId = useDemo((s) => s.farmId);
  const seasons = SEASONS.filter((s) => s.farmId === farmId);
  // derived, not stored: the selected farm can change after the first render
  const [picked, setPicked] = useState<string | null>(null);
  const seasonId = picked && seasons.some((s) => s.id === picked) ? picked : reportSeason;
  const [basis, setBasis] = useState<"actual" | "planned" | "committed">("actual");

  usePageControl("money", (patch) => {
    if (typeof patch.seasonId === "string" && seasons.some((s) => s.id === patch.seasonId)) setPicked(patch.seasonId);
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
  const costSteps = steps.filter((s) => s.kind === "sub");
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
            <select className="select" style={{ width: "auto", minHeight: 40 }} value={seasonId} onChange={(e) => setPicked(e.target.value)}>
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
      <div className="plots mny-top">
        <section className="plot mny-flow" aria-labelledby="wf-h">
          <SectionHead id="wf-h" title={`${d.money.netMargin}, ${basisLabel.toLowerCase()}`}
            action={<div role="group" aria-label={d.money.basisNote} style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
              {(["actual", "planned", "committed"] as const).map((b) => <button key={b} type="button" className="chip" aria-pressed={basis === b} onClick={() => setBasis(b)}>{d.money[b]}</button>)}
            </div>} />
          {m.revenue === 0 && m.totalCost === 0 ? <Notice tone="none" title={d.common.notRecorded} /> : (
            <ChartTable title={lt(seasons.find((s) => s.id === seasonId)?.name, locale)}
              summary={steps.map((s) => `${s.label} ${s.value / 100}`).join(", ")}
              chart={m.revenue > 0 && m.net >= 0 && costSteps.every((s) => s.value > 0)
                ? <RiverChart key={`${seasonId}-${basis}`} revenue={m.revenue} costs={costSteps} net={m.net} revenueLabel={d.money.revenue} netLabel={d.money.netMargin} />
                : <Waterfall steps={steps} />}
              table={<table className="table"><thead><tr><th scope="col">{d.money.ledger.category}</th><th scope="col" className="r">{d.money.ledger.amount}</th></tr></thead>
                <tbody>{steps.map((s) => <tr key={s.label}><th scope="row">{s.label}</th><td className="r num"><Money value={(s.kind === "sub" ? -s.value : s.value) as Paise} /></td></tr>)}</tbody></table>} />
          )}
        </section>
      </div>
      <div className="plots td-row mny-row">
        <section className="plot dye-turmeric">
          <h2 className="sh-t">{d.money.actualNet}</h2>
          <p className="kpi"><RollMoney value={a.net} /></p>
          <p className="plot-lead">{fmt(d.money.coverageBody, { n: a.recordedCategories, total: COST_CATEGORIES.length, v: a.verifiedShare.verified, e: a.verifiedShare.total })}</p>
        </section>
        <section className="plot dye-paddy"><h2 className="sh-t">{d.money.revenue}</h2><p className="kpi"><RollMoney value={a.revenue} /></p><p className="plot-lead">{d.money.cashBasis}</p></section>
        <section className="plot dye-madder"><h2 className="sh-t">{d.money.totalCosts}</h2><p className="kpi"><RollMoney value={a.totalCost} /></p><p className="plot-lead">{d.money.actual}</p></section>
      </div>
      <div className="wrap stack mny-rest">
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
